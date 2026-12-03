import { emit, on } from '@create-figma-plugin/utilities'
import { h } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { countText } from '../lib/charcount'
import type { GetSelectedTextHandler, ScopeChangedHandler, SelectedTextHandler } from '../types'
import { DetailHeader } from './components'

// Karakter sayacı: tasarımcı yazar/yapıştırır ya da kanvasta metin katmanı seçer; sayılar canlı.
// Seçim kalkınca ana ekrana dönmez (araç seçimsiz de çalışır). Metin katmanı seçilince alan onunla dolar;
// metin olmayan bir şey seçilirse alandaki yazı korunur. Alandaki değişiklik kanvasa yazılmaz.

export function CharCountScreen({ onBack }: { onBack: () => void }) {
  const [text, setText] = useState('')
  const [fromSelection, setFromSelection] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const offText = on<SelectedTextHandler>('SELECTED_TEXT', (selected) => {
      if (selected === null) return
      setText(selected)
      setFromSelection(true)
    })
    const offScope = on<ScopeChangedHandler>('SCOPE_CHANGED', () => emit<GetSelectedTextHandler>('GET_SELECTED_TEXT'))
    emit<GetSelectedTextHandler>('GET_SELECTED_TEXT')
    // Geçiş animasyonu bitince imleç alanda olsun: hemen yazılabilsin/yapıştırılabilsin.
    const timer = window.setTimeout(() => areaRef.current?.focus(), 450)
    return () => {
      offText()
      offScope()
      window.clearTimeout(timer)
    }
  }, [])

  const counts = countText(text)

  // Alan içeriğe göre uzar (en az 6, en fazla ~20 satır); boş ekranı dev bir kutu kaplamaz.
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 140), 420)}px`
  }, [text])

  return (
    <div class="screen">
      <DetailHeader title="Karakter Sayacı" onBack={onBack} />
      <div class="content charcount">
        <div class="charcount__box">
          <textarea
            ref={areaRef}
            class="charcount__area t-body"
            placeholder="Metni yapıştır, yaz ya da kanvasta bir metin katmanı seç."
            value={text}
            spellcheck={false}
            onInput={(e) => {
              setText(e.currentTarget.value)
              setFromSelection(false)
            }}
          />
          <div class="charcount__bar" aria-live="polite">
            <span class="charcount__stat charcount__stat--main">
              <b>{counts.chars}</b> karakter
            </span>
            <span class="charcount__stat">
              <b>{counts.words}</b> kelime
            </span>
            <span class="charcount__stat">
              <b>{counts.lines}</b> satır
            </span>
            {text !== '' && (
              <button
                type="button"
                class="charcount__clear t-caption"
                onClick={() => {
                  setText('')
                  setFromSelection(false)
                  areaRef.current?.focus()
                }}
              >
                Temizle
              </button>
            )}
          </div>
        </div>
        {fromSelection && <span class="t-caption subtler">Seçili metin katmanından alındı.</span>}
      </div>
    </div>
  )
}
