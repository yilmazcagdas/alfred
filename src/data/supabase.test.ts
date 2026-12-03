import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { allowedDomains, loadCompany } from '../../scripts/company.mjs'
import { config, setConfig, type CompanyConfig } from '../config'
import { flushFeedback, loadFeedback, loadMyReplies, markRepliesRead, sendReply, setFeedbackStatus, unseenFeedback } from './feedback'
import { flushGames, loadGames, logGame, openMatch, settleOpenMatch } from './game'
import { ignoreValue, loadIgnoredValues, unignoreValue } from './ignored-values'
import { functionUrl, headers, rest, socketUrl, supabaseOn } from './supabase'
import { addTeamWord, loadTeamWords, removeTeamWord, teamWords } from './team-words'
import { loadToolOrder, recordToolUse } from './tool-order'
import { flushUsage, loadUsage, logUsage } from './usage'

const base = config()
const withSupabase = (supabase: CompanyConfig['supabase']) => setConfig({ ...base, supabase })
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  const store = new Map<string, unknown>()
  vi.stubGlobal('figma', {
    currentUser: { id: 'u1', name: 'Deniz Aktan' },
    fileKey: 'dosya',
    root: { name: 'Dosya' },
    clientStorage: {
      getAsync: async (k: string) => store.get(k),
      setAsync: async (k: string, v: unknown) => void store.set(k, v),
      deleteAsync: async (k: string) => void store.delete(k)
    }
  })
})
afterEach(() => {
  setConfig(base)
  vi.unstubAllGlobals()
})

describe('Supabase bağlı değilken', () => {
  it('hiçbir veri çağrısı ağa çıkmaz ve hata fırlatmaz', async () => {
    withSupabase(null)
    const fetchSpy = vi.fn(() => Promise.reject(new Error('ağa çıkılmamalıydı')))
    vi.stubGlobal('fetch', fetchSpy)
    expect(supabaseOn()).toBe(false)

    logUsage('dates')
    flushUsage()
    recordToolUse('dates')
    openMatch({ id: 'u2', name: 'Rakip' })
    flushGames()
    flushFeedback()
    await Promise.all([
      loadUsage(null),
      loadToolOrder(),
      logGame('win', 5),
      loadGames(null),
      settleOpenMatch(),
      loadFeedback(),
      unseenFeedback(),
      loadMyReplies(),
      sendReply(1, 'cevap'),
      markRepliesRead([1]),
      setFeedbackStatus(1, 'cozuldu'),
      loadTeamWords(true),
      loadIgnoredValues('dosya')
    ])
    await tick()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('"Yoksay" listeleri cihazda çalışmaya devam eder', async () => {
    withSupabase(null)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('ağa çıkılmamalıydı'))))
    await addTeamWord('örnekkelime')
    expect(teamWords()).toContain('örnekkelime')
    await removeTeamWord('örnekkelime')
    expect(teamWords()).not.toContain('örnekkelime')
    await ignoreValue('dosya', '1:2', ['fill'], '#fff')
    await unignoreValue('dosya', '1:2', ['fill'])
  })
})

describe('Supabase bağlıyken', () => {
  const supabase = { url: 'https://ornekproje.supabase.co', key: 'sb_ornek_anahtar' }

  it('adresler ayardaki projeden kurulur', () => {
    withSupabase(supabase)
    expect(supabaseOn()).toBe(true)
    expect(rest('feedback')).toBe('https://ornekproje.supabase.co/rest/v1/feedback')
    expect(functionUrl('claude')).toBe('https://ornekproje.supabase.co/functions/v1/claude')
    expect(socketUrl()).toBe('wss://ornekproje.supabase.co/realtime/v1/websocket?apikey=sb_ornek_anahtar&vsn=1.0.0')
    expect(headers()).toEqual({ apikey: 'sb_ornek_anahtar', Authorization: 'Bearer sb_ornek_anahtar' })
  })

  it('istekler ayardaki projeye gider', async () => {
    withSupabase(supabase)
    const fetchSpy = vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchSpy)
    await loadUsage(null)
    const urls = (fetchSpy.mock.calls as unknown as [string][]).map(([u]) => u)
    expect(urls.length).toBeGreaterThan(0)
    for (const u of urls) expect(u.startsWith('https://ornekproje.supabase.co/rest/v1/usage_events')).toBe(true)
  })

  it('manifest alan adları: https ve wss', () => {
    const { config: empty } = loadCompany('yok-boyle-bir-klasor')
    expect(allowedDomains(empty).some((d) => d.includes('supabase'))).toBe(false)
    expect(allowedDomains({ ...(empty as object), supabase })).toEqual(
      expect.arrayContaining(['https://ornekproje.supabase.co', 'wss://ornekproje.supabase.co'])
    )
  })
})
