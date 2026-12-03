import { describe, expect, it } from 'vitest'

import { visibilityChecker } from './text'

type Fake = { id: string; type: string; visible?: boolean; parent: Fake | null }

const node = (id: string, parent: Fake | null, visible = true): Fake => ({ id, type: 'FRAME', visible, parent })

describe('visibilityChecker', () => {
  const page: Fake = { id: 'p', type: 'PAGE', parent: null }
  const screen = node('s', page)
  const hidden = node('h', screen, false)
  const a = node('a', hidden)
  const b = node('b', screen)

  it('gizli atanın altındaki katman görünmez, kardeş dal görünür', () => {
    const isVisible = visibilityChecker()
    expect(isVisible(a as unknown as BaseNode)).toBe(false)
    expect(isVisible(b as unknown as BaseNode)).toBe(true)
    expect(isVisible(screen as unknown as BaseNode)).toBe(true)
  })

  it('ataları bir kez okur (önbellek)', () => {
    let reads = 0
    const counted = new Proxy(screen, {
      get(target, key) {
        if (key === 'visible') reads += 1
        return Reflect.get(target, key)
      }
    })
    const c1 = node('c1', counted)
    const c2 = node('c2', counted)
    const isVisible = visibilityChecker()
    isVisible(c1 as unknown as BaseNode)
    isVisible(c2 as unknown as BaseNode)
    expect(reads).toBe(1)
  })
})
