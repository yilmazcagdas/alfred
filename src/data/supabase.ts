// Supabase bağlantısı: adres ve anahtar şirket ayarından gelir (company/alfred.config.json). Ayar yoksa ekip
// özellikleri (kullanım, geri bildirim, ortak sözlük, oyun, İkinci göz) kapalıdır; istekler ağa çıkmadan düşer.

import { config } from '../config'

export class SupabaseOff extends Error {
  constructor() {
    super('Supabase bağlı değil')
  }
}

export const supabaseOn = (): boolean => config().supabase !== null
export const base = (): string => config().supabase?.url ?? ''
export const key = (): string => config().supabase?.key ?? ''
export const headers = (): Record<string, string> => ({ apikey: key(), Authorization: `Bearer ${key()}` })
export const rest = (table: string): string => `${base()}/rest/v1/${table}`
export const functionUrl = (name: string): string => `${base()}/functions/v1/${name}`
export const socketUrl = (): string => `${base().replace(/^https:/, 'wss:')}/realtime/v1/websocket?apikey=${key()}&vsn=1.0.0`

/** `fetch`, ama Supabase bağlı değilse ağa çıkmadan reddeder (çağıranlar bunu ağ hatası gibi karşılar). */
export function sbFetch(input: string, init?: RequestInit): Promise<Response> {
  if (!supabaseOn()) return Promise.reject(new SupabaseOff())
  return fetch(input, init)
}
