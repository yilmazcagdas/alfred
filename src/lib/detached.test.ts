import { describe, expect, it } from 'vitest'

import { bestVariant, componentNameKey, hasPath, pathKey, shapeSignature, type ShapeNode } from './detached'

describe('componentNameKey', () => {
  it('boşluk ve büyük/küçük harf farkını yok sayar', () => {
    expect(componentNameKey('Molecules / Product Card')).toBe(componentNameKey('molecules/product  card'))
    expect(componentNameKey('Atoms / İndirim')).toBe('atoms/indirim')
  })
  it('yollu adı tanır', () => {
    expect(hasPath('Atoms / Button')).toBe(true)
    expect(hasPath('Header')).toBe(false)
  })
})

const button = (label: string): ShapeNode => ({
  type: 'COMPONENT',
  name: 'Type=Primary',
  children: [
    { type: 'INSTANCE', name: 'Icon', children: [{ type: 'VECTOR', name: 'v' }] },
    { type: 'TEXT', name: label }
  ]
})

describe('shapeSignature', () => {
  it('kök türü ve adı sayılmaz, kopyanın içine inilmez', () => {
    const detached: ShapeNode = { ...button('Label'), type: 'FRAME', name: 'Benim butonum' }
    detached.children![0].children = [{ type: 'VECTOR', name: 'farklı' }]
    expect(shapeSignature(detached)).toBe(shapeSignature(button('Label')))
  })
  it('çocuk adı ya da türü farklıysa imza farklı', () => {
    expect(shapeSignature(button('Title'))).not.toBe(shapeSignature(button('Label')))
  })
})

describe('bestVariant', () => {
  it('yapısı aynı olanlardan boyutu en yakını seçer', () => {
    const variants = [
      { id: 'a', signature: 'x', width: 100, height: 40 },
      { id: 'b', signature: 'x', width: 200, height: 48 },
      { id: 'c', signature: 'y', width: 199, height: 48 }
    ]
    expect(bestVariant({ signature: 'x', width: 198, height: 48 }, variants)?.id).toBe('b')
    expect(bestVariant({ signature: 'z', width: 198, height: 48 }, variants)).toBeNull()
  })
})

describe('pathKey', () => {
  it('ad + sıra', () => {
    expect(pathKey([{ name: 'Row ', nth: 1 }, { name: 'Label', nth: 0 }])).toBe('Row#1/Label#0')
  })
})
