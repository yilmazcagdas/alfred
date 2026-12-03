import { describe, expect, it } from 'vitest'

import {
  chosenKinds,
  heldBackNote,
  guardedVariableFields,
  isSystemCollection,
  isSystemComponent,
  isSystemStyle,
  isSystemVariable,
  quarantineParts,
  quarantineSummary,
  styleStays,
  type SystemLists
} from './quarantine'

const lists: SystemLists = {
  styles: new Set(['ds-style']),
  variables: new Set(['ds-var']),
  collections: new Set(['ds-semantic']),
  components: new Set(['ds-button', 'kit-set'])
}

describe('isSystemStyle', () => {
  it('sistem kütüphanesinin yayındaki stili kalır', () => {
    expect(isSystemStyle({ remote: true, key: 'ds-style' }, lists)).toBe(true)
  })
  it('başka kütüphane, yerel stil ve bulunamayan stil sistem dışı', () => {
    expect(isSystemStyle({ remote: true, key: 'old-kit-style' }, lists)).toBe(false)
    // Aynı key'li yerel stil (kütüphane dosyasından kopyalanmış) de sistem dışı: taşınınca yerel stil olarak çoğalır.
    expect(isSystemStyle({ remote: false, key: 'ds-style' }, lists)).toBe(false)
    expect(isSystemStyle(null, lists)).toBe(false)
  })
})

describe('isSystemVariable', () => {
  it('listede olan ya da sistem koleksiyonunda duran kütüphane değişkeni kalır', () => {
    expect(isSystemVariable({ remote: true, key: 'ds-var' }, null, lists)).toBe(true)
    expect(isSystemVariable({ remote: true, key: 'hidden' }, { remote: true, key: 'ds-semantic' }, lists)).toBe(true)
  })
  it('yerel ve başka kütüphane değişkeni sistem dışı', () => {
    expect(isSystemVariable({ remote: false, key: 'ds-var' }, null, lists)).toBe(false)
    expect(isSystemVariable({ remote: true, key: 'x' }, { remote: true, key: 'old-collection' }, lists)).toBe(false)
    expect(isSystemVariable(null, null, lists)).toBe(false)
  })
})

describe('isSystemCollection', () => {
  it('yalnızca kütüphaneden gelen sistem koleksiyonu', () => {
    expect(isSystemCollection({ remote: true, key: 'ds-semantic' }, lists)).toBe(true)
    expect(isSystemCollection({ remote: false, key: 'ds-semantic' }, lists)).toBe(false)
    expect(isSystemCollection(null, lists)).toBe(false)
  })
})

describe('isSystemComponent', () => {
  it('bileşen ya da set key listede', () => {
    expect(isSystemComponent({ remote: true, key: 'ds-button' }, null, lists)).toBe(true)
    expect(isSystemComponent({ remote: true, key: 'variant' }, 'kit-set', lists)).toBe(true)
  })
  it('yerel ana bileşen, başka kütüphane, ana bileşeni bulunamayan sistem dışı', () => {
    expect(isSystemComponent({ remote: false, key: 'ds-button' }, null, lists)).toBe(false)
    expect(isSystemComponent({ remote: true, key: 'old' }, 'old-set', lists)).toBe(false)
    expect(isSystemComponent(null, null, lists)).toBe(false)
  })
})

describe('guardedVariableFields', () => {
  it('sistem stili bağlı alanın değişkenlerine dokunulmaz', () => {
    const g = guardedVariableFields(['fillStyleId', 'textStyleId'])
    expect(g.has('fills')).toBe(true)
    expect(g.has('fontSize')).toBe(true)
    expect(g.has('strokes')).toBe(false)
  })
})

describe('quarantineParts', () => {
  it('yalnızca sıfır olmayan türler, sabit sırayla', () => {
    expect(quarantineParts({ styles: 8, variables: 0, modes: 0, instances: 3 }).map((p) => p.kind)).toEqual(['styles', 'instances'])
    expect(quarantineParts({ styles: 0, variables: 0, modes: 0, instances: 0 })).toEqual([])
  })
})

describe('quarantineSummary', () => {
  it('yalnızca bulunan türler', () => {
    expect(quarantineSummary({ styles: 3, variables: 5, modes: 0, instances: 2 })).toBe('3 stil · 5 değişken · 2 bileşen')
    expect(quarantineSummary({ styles: 0, variables: 0, modes: 1, instances: 0 })).toBe('1 değişken modu')
    expect(quarantineSummary({ styles: 0, variables: 0, modes: 0, instances: 0 })).toBe('')
  })
})

describe('chosenKinds', () => {
  it('kapatılan kutucuk ve sayısı sıfır olan tür Kopar\'a gitmez', () => {
    const counts = { styles: 3, variables: 1, modes: 0, instances: 2 }
    expect(chosenKinds(counts, new Set())).toEqual(['styles', 'variables', 'instances'])
    expect(chosenKinds(counts, new Set(['variables', 'instances']))).toEqual(['styles'])
    expect(chosenKinds(counts, new Set(['styles', 'variables', 'instances']))).toEqual([])
  })
})

describe('styleStays', () => {
  it('sistem stili hep kalır; sistem dışı stil yalnızca stiller koparılmıyorsa', () => {
    expect(styleStays(true, true)).toBe(true)
    expect(styleStays(false, true)).toBe(false)
    expect(styleStays(false, false)).toBe(true)
  })
})

describe('heldBackNote', () => {
  it('kalan yoksa boş, varsa tek not', () => {
    expect(heldBackNote({ variables: 0, modes: 0 })).toBe('')
    expect(heldBackNote({ variables: 2, modes: 0 })).toBe('2 değişken koparmadığın stillerin içinde kaldı; onlar için Stil kutucuğunu da aç.')
    expect(heldBackNote({ variables: 0, modes: 1 })).toMatch(/^Değişken modu kaldı/)
    expect(heldBackNote({ variables: 1, modes: 1 }).split('; ').length).toBe(3)
  })
})
