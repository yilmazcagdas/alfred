// obfedes · İkinci göz: Claude'a istek (UI tarafı). Claude API anahtarı plugin'de DEĞİL: istek Supabase Edge
// Function `claude`'a gider (supabase/functions/claude/index.ts), anahtar orada gizli (Supabase secret
// ANTHROPIC_API_KEY). Ara katman yalnızca Haiku'ya ve sınırlı uzunluğa izin verir. SDK'nın adresi ara katmana çevrilir.

import Anthropic from '@anthropic-ai/sdk'
import { functionUrl, headers } from '../data/supabase'
import {
  MEANING_EFFORT,
  MEANING_MODEL,
  MEANING_SCHEMA,
  meaningSystem,
  matchFindings,
  meaningPrompt,
  type MeaningFinding,
  type MeaningScreen
} from '../lib/meaning'

/** Testte tipik 6–8 sn, ara sıra 75 sn: tek deneme en fazla 30 sn beklenir, takılan istek bir kez yeniden denenir
 *  (1.7.6; önceden 45 sn + yeniden deneme, takılan tek ekran bütün taramayı 90 sn'ye çekebiliyordu). */
const TIMEOUT_MS = 30_000
/** Aynı anda en fazla 6 ekran (1.7.6; önceden 3: 18 ekran 6 tur ≈ 1–1,5 dk, şimdi 3 tur). Hız sınırına takılırsa
 *  SDK `retry-after` kadar bekleyip bir kez yeniden dener. */
const PARALLEL = 6

let client: Anthropic | null = null
const getClient = () =>
  (client ??= new Anthropic({
    baseURL: functionUrl('claude'),
    // Gerçek anahtar ara katmanda; SDK boş anahtar kabul etmediği için yer tutucu.
    apiKey: 'proxied',
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
    timeout: TIMEOUT_MS,
    defaultHeaders: headers()
  }))

export interface MeaningRun {
  findings: MeaningFinding[]
  /** Cevap alınamayan ekranlar (zaman aşımı, ağ, sınır). */
  failed: { screen: string; reason: string }[]
}

async function askScreen(screen: MeaningScreen, signal: AbortSignal): Promise<MeaningFinding[]> {
  const message = await getClient().messages.create(
    {
      model: MEANING_MODEL,
      max_tokens: 4000,
      system: [{ type: 'text', text: meaningSystem(), cache_control: { type: 'ephemeral' } }],
      output_config: { effort: MEANING_EFFORT, format: { type: 'json_schema', schema: MEANING_SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: 'user', content: meaningPrompt(screen) }]
    },
    { signal }
  )
  if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') return []
  const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
  try {
    return matchFindings(screen, JSON.parse(text))
  } catch {
    return []
  }
}

function reasonOf(error: unknown): string {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return `Cevap ${TIMEOUT_MS / 1000} saniyede gelmedi.`
  if (error instanceof Anthropic.RateLimitError) return 'Kısa sürede çok istek gitti, biraz sonra yeniden dene.'
  if (error instanceof Anthropic.NotFoundError) return 'Supabase ara katmanı kurulmamış.'
  if (error instanceof Anthropic.APIConnectionError) return 'İnternete ulaşılamadı.'
  if (error instanceof Anthropic.APIError) return `Claude cevap vermedi (${error.status ?? 'hata'}).`
  return 'Beklenmeyen bir hata oldu.'
}

/** Ekranları en fazla 6 paralel sorar; her ekran bitince `onScreen` ile ilerleme ve o ana kadarki bulgular.
 *  En kalabalık ekranlar önce gider (uzun ekran sona kalıp taramayı tek başına uzatmasın); bulgular yine ekran sırasıyla. */
export async function runMeaning(
  screens: MeaningScreen[],
  signal: AbortSignal,
  onScreen: (done: number, findings: MeaningFinding[]) => void
): Promise<MeaningRun> {
  const findings: MeaningFinding[] = []
  const failed: MeaningRun['failed'] = []
  const queue = screens.map((s, i) => ({ s, i })).sort((a, b) => b.s.texts.length - a.s.texts.length || a.i - b.i)
  const byIndex: MeaningFinding[][] = []
  let done = 0
  const worker = async () => {
    while (queue.length > 0 && !signal.aborted) {
      const { s, i } = queue.shift() as { s: MeaningScreen; i: number }
      try {
        byIndex[i] = await askScreen(s, signal)
      } catch (error) {
        if (signal.aborted) return
        failed.push({ screen: s.name, reason: reasonOf(error) })
      }
      done++
      // Ekran sırası korunur (paralel cevaplar karışık gelir).
      findings.splice(0, findings.length, ...byIndex.flatMap((x) => x ?? []))
      onScreen(done, [...findings])
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, screens.length) }, worker))
  return { findings, failed }
}
