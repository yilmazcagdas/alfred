// Ekip ve rehber karakter: şirket ayarından (company/team.json). Ayar yoksa liste boş, rehber yok.

import { config } from '../config'
import type { MentorConfig } from '../config'
import type { Designer } from './team'

export const designers = (): Designer[] => config().team.members
export const mentor = (): MentorConfig | null => config().team.mentor
/** Rehber tanımlı değilse oyunda rakip Alfred'in kendisi. */
export const mentorName = (): string => mentor()?.name ?? 'Alfred'
export const mentorFirstName = (): string => mentorName().split(/\s+/)[0]
export const mentorAvatar = (): string | null => mentor()?.avatar || null
