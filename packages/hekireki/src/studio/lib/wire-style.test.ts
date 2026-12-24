import { describe, expect, it } from 'vite-plus/test'

import { layoutStorageKey, nextWireStyle, resolveWireStyle } from './wire-style.js'

describe('layoutStorageKey', () => {
  it('namespaces the key by schema path', () => {
    expect(layoutStorageKey('prisma/schema.prisma')).toBe(
      'hekireki-studio:layout:prisma/schema.prisma',
    )
  })
})

describe('resolveWireStyle', () => {
  it('keeps the stored choice, and is curved when nobody chose', () => {
    expect(resolveWireStyle('orthogonal')).toBe('orthogonal')
    expect(resolveWireStyle('curved')).toBe('curved')
    expect(resolveWireStyle(null)).toBe('curved')
    expect(resolveWireStyle('garbage')).toBe('curved')
  })
})

describe('nextWireStyle', () => {
  it('flips between curved and orthogonal', () => {
    expect(nextWireStyle('curved')).toBe('orthogonal')
    expect(nextWireStyle('orthogonal')).toBe('curved')
  })
})
