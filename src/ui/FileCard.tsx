import { h } from 'preact'
import { useState } from 'preact/hooks'

import { formatDay, groupVersions, relativeTime, shortTime } from '../lib/file-info'
import type { FileInfo } from '../types'
import { Collapse, Person } from './components'
import { Icon } from './icons'

// Ana ekran · Dosya kartı. Yalnızca gösterim: oluşturan, tahmini oluşturulma, son güncelleme,
// açılınca son kayıtlar. Veri REST'ten (src/notify/file-info.ts); token yoksa tek satır bağlantı daveti.

/** Açık listede gösterilen satır (otomatik kayıtlar birleştikten sonra). */
const MAX_ROWS = 12

export function FileCard(props: { info: FileInfo; onConnect: () => void }) {
  const [open, setOpen] = useState(false)
  const { info } = props

  if (info.state === 'loading')
    return (
      <div class="card file-card">
        <span class="t-caption subtle">Dosya bilgisi okunuyor…</span>
      </div>
    )
  if (info.state === 'none')
    return (
      <div class="card file-card file-connect">
        <div class="file-connect__head">
          <span class="file-connect__icon" aria-hidden="true">
            <Icon name="key" size={18} />
          </span>
          <div class="file-connect__text">
            <span class="pill file-connect__step">İlk adım</span>
            <span class="t-body-strong">Figma token’ını ekle</span>
          </div>
        </div>
        <span class="t-caption subtle">
          Dosya geçmişi, Açık Yorumlar ve kütüphane araçları token’la çalışır. Bir kez eklemen yeter.
        </span>
        <button class="button button--primary file-connect__button" onClick={props.onConnect}>
          Token’ı ekle
        </button>
      </div>
    )
  if (info.state === 'error')
    return (
      <div class="card file-card">
        <span class="t-caption subtle">{info.message}</span>
      </div>
    )

  const groups = info.versions === null ? [] : groupVersions(info.versions)
  const shown = groups.slice(0, MAX_ROWS)
  const created =
    info.created === null
      ? info.createdPending
        ? 'Hesaplanıyor…'
        : null
      : formatDay(info.created.at)

  return (
    <div class="card file-card">
      <div class="selection-rows">
        {info.creator !== null && (
          <div class="selection-row selection-row--center">
            <span class="t-caption subtler selection-label">Oluşturan</span>
            <div class="selection-names">
              <Person name={info.creator} size="md" />
            </div>
          </div>
        )}
        {created !== null && (
          <div class="selection-row">
            <span class="t-caption subtler selection-label">Oluşturulma</span>
            <div class="selection-names">
              <span class="file-card__value">
                <span class="t-body-strong">{created}</span>
                {info.created !== null && <span class="pill pill--muted file-card__tag">Tahmini</span>}
              </span>
            </div>
          </div>
        )}
        {info.lastTouchedAt !== null && (
          <div class="selection-row">
            <span class="t-caption subtler selection-label" title="Son güncelleme">Son günc.</span>
            <div class="selection-names">
              <span class="t-body">
                <span class="t-body-strong">{relativeTime(info.lastTouchedAt)}</span>
                {info.lastTouchedBy !== null && <span class="subtle"> · {info.lastTouchedBy}</span>}
              </span>
            </div>
          </div>
        )}
      </div>

      <div class="file-card__history-head">
        <span class="t-caption subtle">
          {info.versionsError ?? (info.versions === null ? 'Sürüm geçmişi okunuyor…' : 'Sürüm geçmişi')}
        </span>
        {groups.length > 0 && (
          <button class="select-link t-caption" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Gizle' : 'Göster'}
          </button>
        )}
      </div>
      <Collapse open={open && groups.length > 0} space="var(--space-xs)">
        <ul class="vh-list">
          {shown.map((g) => (
            <li key={g.key} class="vh-row">
              <div class="vh-row__main">
                {g.label !== null ? (
                  <span class="t-body-strong">{g.label}</span>
                ) : (
                  <span class="t-body">
                    {g.user}
                    <span class="subtler"> düzenledi</span>
                  </span>
                )}
                {g.label !== null && (
                  <span class="t-caption subtle">
                    {g.user}
                    {g.description !== null && ` · ${g.description}`}
                  </span>
                )}
              </div>
              <span class="t-caption subtler vh-row__time">{shortTime(g.at)}</span>
            </li>
          ))}
        </ul>
        {groups.length > shown.length && (
          <span class="t-caption subtler vh-more">Daha eski kayıtlar Figma’nın sürüm geçmişinde.</span>
        )}
      </Collapse>
      <button class="link t-caption subtler connect-remove" onClick={props.onConnect}>
        Figma bağlantısı
      </button>
    </div>
  )
}
