import { describe, expect, it } from 'vitest'

import { cleanupKinds, cleanupSkippedPage, isDefaultName, type CleanupNodeInfo } from './cleanup'

const base: CleanupNodeInfo = {
  type: 'FRAME',
  name: '101-D · Sepet',
  visible: true,
  childCount: 3,
  hasPaint: true,
  drawsArtwork: false,
  parentType: 'SECTION',
  pageHasSections: true
}

describe('isDefaultName', () => {
  it('Figma adlarını tanır', () => {
    expect(isDefaultName('Frame 123')).toBe(true)
    expect(isDefaultName('Group')).toBe(true)
    expect(isDefaultName('Section 4')).toBe(true)
    expect(isDefaultName('Frame 12 copy')).toBe(false)
    expect(isDefaultName('Framework')).toBe(false)
    expect(isDefaultName('101-D · Sepet')).toBe(false)
  })
})

describe('cleanupKinds', () => {
  it('düzgün ekran temiz', () => {
    expect(cleanupKinds(base)).toEqual([])
  })
  it('gizli katman; arka plan kaynağı muaf', () => {
    expect(cleanupKinds({ ...base, visible: false })).toEqual(['hidden'])
    expect(cleanupKinds({ ...base, visible: false, name: '101-D · Arka plan kaynağı' })).toEqual([])
  })
  it('boş frame: üst düzeyde her zaman, içeride yalnızca boyasızsa', () => {
    expect(cleanupKinds({ ...base, childCount: 0 })).toEqual(['empty'])
    expect(cleanupKinds({ ...base, childCount: 0, parentType: 'FRAME' })).toEqual([])
    expect(cleanupKinds({ ...base, childCount: 0, parentType: 'FRAME', hasPaint: false })).toEqual(['empty'])
    expect(cleanupKinds({ ...base, type: 'SECTION', childCount: 0, parentType: 'PAGE' })).toEqual(['empty'])
  })
  it('üst düzeyde çizim yapan boş frame (desen, degrade, görsel) boş sayılmaz', () => {
    expect(cleanupKinds({ ...base, childCount: 0, drawsArtwork: true })).toEqual([])
    expect(cleanupKinds({ ...base, childCount: 0, drawsArtwork: true, parentType: 'PAGE', pageHasSections: false })).toEqual([])
    // tek düz renkli (beyaz artboard) boş ekran yine boş
    expect(cleanupKinds({ ...base, childCount: 0, drawsArtwork: false })).toEqual(['empty'])
  })
  it('section dışında yalnızca sayfada section varken', () => {
    expect(cleanupKinds({ ...base, parentType: 'PAGE' })).toEqual(['outside'])
    expect(cleanupKinds({ ...base, parentType: 'PAGE', pageHasSections: false })).toEqual([])
  })
  it('varsayılan ad yalnızca üst düzeyde, türler birleşir', () => {
    expect(cleanupKinds({ ...base, name: 'Frame 123', parentType: 'FRAME' })).toEqual([])
    expect(cleanupKinds({ ...base, name: 'Frame 123', parentType: 'PAGE', childCount: 0 })).toEqual([
      'empty',
      'outside',
      'default-name'
    ])
  })
})

describe('kapak ve taslak sayfası', () => {
  it('sayfa taramasında atlanır, akış sayfası taranır', () => {
    expect(cleanupSkippedPage('🖼️ Cover')).toBe('cover')
    expect(cleanupSkippedPage('     🚧 Drafts')).toBe('draft')
    expect(cleanupSkippedPage('Taslaklar')).toBe('draft')
    expect(cleanupSkippedPage('     ↳ Happy Coding...')).toBeNull()
  })
})
