import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useState } from 'preact/hooks'

import type {
  ClearFigmaTokenHandler,
  FigmaConnection,
  FigmaTokenSavedHandler,
  OpenUrlHandler,
  SaveFigmaTokenHandler
} from '../types'
import { Button, DetailHeader, Notice } from './components'
import { Icon } from './icons'

// Figma bağlantısı (eski Figma 08 · Bağlantılar 26:509). Token rehberi dört adım; alan son adımda.

const GUIDE_URL = 'https://help.figma.com/hc/en-us/articles/8085703771159-Manage-personal-access-tokens'

/**
 * Token'da işaretlenecek izinler; adlar Figma'nın "Generate new token" ekranındakiyle birebir aynı.
 * Yazan tek izin file_comments:write: yalnızca tasarımcı isteyince yoruma "✅ Düzeltildi" yanıtı.
 * Diğerleri salt okuma. folders:read bugün kullanılmıyor, sıradaki işler için baştan isteniyor, çünkü Figma
 * token'ın izinlerini sonradan değiştirmiyor.
 */
// Ekranda yalnızca adlar yan yana yazar; neden gerektikleri burada:
// file_metadata:read → dosyanın klasörü ve Dosya kartı · library_content:read → sistem kütüphanelerinin bileşen listesi ·
// library_assets:read → diğer kütüphanelerin adları (Detay) · folders:read → klasör yapısı ·
// file_versions:read → Dosya kartındaki sürüm geçmişi · file_comments:read → açık yorumlar ·
// file_comments:write → yoruma "✅ Düzeltildi" yanıtı
const SCOPES = [
  'file_metadata:read',
  'library_content:read',
  'library_assets:read',
  'folders:read',
  'file_versions:read',
  'file_comments:read',
  'file_comments:write'
]

/** Bağlı değilken durum yazılmaz: ekranın kendisi zaten bağlanma rehberi. */
const STATUS: Record<Exclude<FigmaConnection['state'], 'none'>, { tone: 'success' | 'error'; text: string }> = {
  ok: { tone: 'success', text: 'Figma’ya bağlı. Token’ı değiştirmek için aşağıdaki adımları yeniden izle.' },
  invalid: { tone: 'error', text: 'Kayıtlı token çalışmıyor. Yeni bir token oluşturup yapıştır.' },
  offline: { tone: 'error', text: 'Figma’ya ulaşılamadı. İnternet bağlantını kontrol et.' }
}

/** Figma ekranındaki adlar birebir, kod yazısıyla. */
function Ui(props: { children: string }) {
  return <code class="scope">{props.children}</code>
}

/** Bağlanınca ekranda kalınmaz: onConnected ana ekrana götürür ve orada "Figma’ya bağlandın" der. */
export function ConnectionsScreen(props: { connection: FigmaConnection | null; onBack: () => void; onConnected: () => void }) {
  const [token, setToken] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(
    () =>
      on<FigmaTokenSavedHandler>('FIGMA_TOKEN_SAVED', (result) => {
        setSaving(false)
        setError(result)
        if (result === null) {
          setSaved(true)
          setToken('')
          props.onConnected()
        }
      }),
    []
  )

  const state = props.connection?.state ?? 'none'
  const save = () => {
    if (token.trim() === '' || saving) return
    setSaving(true)
    setError(null)
    setSaved(false)
    emit<SaveFigmaTokenHandler>('SAVE_FIGMA_TOKEN', token)
  }

  const status = state === 'none' ? null : STATUS[state]

  return (
    <div class="screen">
      <DetailHeader
        title="Figma bağlantısı"
        onBack={props.onBack}
        end={
          state === 'ok' && (
            <button
              class="icon-button tip"
              data-tip="Bağlantıyı kaldır"
              aria-label="Bağlantıyı kaldır"
              onClick={() => emit<ClearFigmaTokenHandler>('CLEAR_FIGMA_TOKEN')}
            >
              <Icon name="unlink" />
            </button>
          )
        }
      />
      <div class="content">
        {saved ? (
          <Notice tone="success">Figma’ya bağlandı.</Notice>
        ) : (
          status !== null && <Notice tone={status.tone}>{status.text}</Notice>
        )}
        {error !== null && <Notice tone="error">{error}</Notice>}

        <ol class="stepper">
          <li class="stepper__item">
            <span class="stepper__no">1</span>
            <div class="stepper__body">
              <div class="row-head">
                <span class="t-body-strong">Figma’da token sayfasını aç</span>
                <button class="select-link t-caption" onClick={() => emit<OpenUrlHandler>('OPEN_URL', GUIDE_URL)}>
                  Rehber
                </button>
              </div>
              <span class="stepper__path">
                <Ui>Settings</Ui>
                <span class="subtler">›</span>
                <Ui>Security</Ui>
                <span class="subtler">›</span>
                <Ui>Generate new token</Ui>
              </span>
            </div>
          </li>
          <li class="stepper__item">
            <span class="stepper__no">2</span>
            <div class="stepper__body">
              <span class="t-body-strong">Adını ve süresini yaz</span>
              <span class="t-caption subtle">
                <Ui>Token name</Ui> alanına Alfred yaz, <Ui>Expiration</Ui> için en uzun süreyi seç.
              </span>
            </div>
          </li>
          <li class="stepper__item">
            <span class="stepper__no">3</span>
            <div class="stepper__body">
              <span class="t-body-strong">Yalnızca bu izinleri işaretle</span>
              <ul class="scopes">
                {SCOPES.map((name) => (
                  <li key={name}>
                    <code class="scope">{name}</code>
                  </li>
                ))}
              </ul>
            </div>
          </li>
          <li class="stepper__item">
            <span class="stepper__no">4</span>
            <div class="stepper__body">
              <span class="t-body-strong">Token’ı kopyala, buraya yapıştır</span>
              <input
                class={`input${error !== null ? ' input--invalid' : ''}`}
                type="password"
                placeholder="figd_…"
                value={token}
                autoComplete="off"
                spellcheck={false}
                onInput={(e) => setToken((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') save()
                }}
              />
              <span class="t-caption subtler">Token yalnızca bu bilgisayarda saklanır.</span>
            </div>
          </li>
        </ol>
      </div>
      <div class="footer">
        <Button disabled={token.trim() === '' || saving} onClick={save}>
          {saving ? 'Deneniyor…' : 'Bağlan'}
        </Button>
      </div>
    </div>
  )
}
