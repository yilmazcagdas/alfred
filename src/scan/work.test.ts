import { describe, expect, it } from 'vitest'

import { Cancelled, ignoreCancelled, latestOnly } from './work'

describe('latestOnly', () => {
  it('yeni iş başlayınca eskisi bir sonraki tick’te iptal olur', async () => {
    const jobs = latestOnly()
    const first = jobs.start()
    await first.tick()
    const second = jobs.start()
    expect(first.cancelled).toBe(true)
    expect(second.cancelled).toBe(false)
    await expect(first.tick()).rejects.toBeInstanceOf(Cancelled)
    await expect(second.tick()).resolves.toBeUndefined()
  })

  it('cancel() çalışan işi durdurur', async () => {
    const jobs = latestOnly()
    const job = jobs.start()
    jobs.cancel()
    await expect(job.tick()).rejects.toBeInstanceOf(Cancelled)
  })

  it('ignoreCancelled yalnızca iptali yutar', () => {
    expect(() => ignoreCancelled(new Cancelled())).not.toThrow()
    expect(() => ignoreCancelled(new Error('x'))).toThrow('x')
  })
})
