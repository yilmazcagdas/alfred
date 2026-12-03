import { h } from 'preact'
import { useEffect, useState } from 'preact/hooks'

import { teamName } from '../team/team'
import { Avatar } from './components'
import { firstName, INVITE_MS } from './XoxScreen'

// Gelen XoX daveti: Alfred'in hangi ekranında olunursa olunsun üstte yüzen kart (ters renk, katmanlı gölge).
// Kapış → oyun ekranı; Sonra → geri çevrilir. Cevapsız kalırsa davet eden tarafla aynı sürede düşer.

const LEAVE_MS = 180
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function XoxInvite(props: { from: string; onAccept: () => void; onDecline: () => void; onExpire: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const close = (then: () => void) => {
    if (leaving) return
    setLeaving(true)
    window.setTimeout(then, reduceMotion() ? 0 : LEAVE_MS)
  }
  useEffect(() => {
    const timer = window.setTimeout(() => close(props.onExpire), INVITE_MS)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <div class={`xox-invite${leaving ? ' xox-invite--leaving' : ''}`} role="alertdialog" aria-live="assertive" aria-label="XoX daveti">
      <div class="xox-invite__head">
        <Avatar name={teamName(props.from)} size="md" />
        <span class="t-body-strong">{firstName(props.from)} sana XoX’ta savaş açtı</span>
      </div>
      <div class="xox-invite__actions">
        <button class="xox-invite__no t-body-strong" onClick={() => close(props.onDecline)}>
          Sonra
        </button>
        <button class="xox-invite__yes t-body-strong" onClick={() => close(props.onAccept)}>
          Kapış
        </button>
      </div>
    </div>
  )
}
