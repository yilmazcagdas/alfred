// Son Kontrol: mevcut araç taramalarını sırayla koşar, her biri bitince sayısını bildirir. Hepsi salt okur.
// Fit Görsel'in ön hesabı (estimateImages) koşmaz: sayım için gerekmez. Bir tarama hata verirse diğerleri sürer.

import {
  countCleanup,
  countDates,
  countDetached,
  countImages,
  countPrices,
  countText,
  countTokens,
  PREFLIGHT_TOOLS,
  type PreflightStep,
  type PreflightTool
} from '../lib/preflight'
import { scanCleanup } from './cleanup'
import { scanDates } from './dates'
import { scanDetached } from './detached'
import { scanImages } from './imagediet'
import { scanPrices } from './prices'
import { currentScope } from './text'
import { scanText } from './textcheck'
import { scanTokens } from './tokens'
import { Cancelled, type Job } from './work'

type Progress = (text: string) => void

const RUNNERS: Record<PreflightTool, (job: Job, progress: Progress) => Promise<PreflightStep>> = {
  text: async (job, progress) => countText(await scanText(job, progress)),
  dates: async (job) => countDates(await scanDates(job)),
  price: async (job) => countPrices(await scanPrices(job)),
  tokens: async (job, progress) => countTokens(await scanTokens(job, progress)),
  detached: async (job, progress) => countDetached(await scanDetached(job, progress)),
  cleanup: async (job, progress) => countCleanup(await scanCleanup(job, progress)),
  imagediet: async (job, progress) => countImages(await scanImages(job, progress))
}

export async function runPreflight(
  job: Job,
  tools: readonly PreflightTool[],
  hooks: {
    start: (tool: PreflightTool) => void
    progress: (tool: PreflightTool, text: string) => void
    step: (tool: PreflightTool, step: PreflightStep) => void
  }
): Promise<'selection' | 'page'> {
  const scope = currentScope().kind === 'page' ? 'page' : 'selection'
  // İstenen sıra ne olursa olsun tarama sırası sabit.
  for (const tool of PREFLIGHT_TOOLS) {
    if (!tools.includes(tool)) continue
    await job.tick()
    hooks.start(tool)
    let step: PreflightStep
    try {
      step = await RUNNERS[tool](job, (text) => {
        if (!job.cancelled) hooks.progress(tool, text)
      })
    } catch (error) {
      if (error instanceof Cancelled) throw error
      console.error(`Alfred: Son Kontrol (${tool})`, error)
      step = { state: 'error' }
    }
    if (job.cancelled) throw new Cancelled()
    hooks.step(tool, step)
  }
  return scope
}
