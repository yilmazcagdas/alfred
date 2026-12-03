import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { HISTORY, VERSION } from './version'

const parse = (v: string) => v.split('.').map(Number)
const cmp = (a: string, b: string) => {
  const [x, y] = [parse(a), parse(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

describe('sürüm', () => {
  it('package.json ile aynı', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    expect(pkg.version).toBe(VERSION)
  })

  it('geçmiş geçerli ve en yeni önce', () => {
    for (const r of HISTORY) {
      expect(r.version).toMatch(/^\d+\.\d+\.\d+$/)
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(r.notes.length).toBeGreaterThan(0)
    }
    for (let i = 1; i < HISTORY.length; i++) {
      expect(cmp(HISTORY[i - 1].version, HISTORY[i].version)).toBeGreaterThan(0)
      expect(HISTORY[i - 1].date >= HISTORY[i].date).toBe(true)
    }
  })
})
