// Bildirimler: dosya düzeyindeki kontroller (seçimden etkilenmez).
// Açık sürümde şimdilik yalnızca Figma bağlantısının durumu. Şirketin dosya kuralları (dosya adı, kapak,
// kütüphaneler, akış düzeni) kurulumla gelen kural setinden okunacak.

import type { NotificationsResult } from '../types'
import { checkConnection } from './folders'

export async function checkNotifications(): Promise<NotificationsResult> {
  return { fileName: figma.root.name, connection: await checkConnection() }
}
