import { describe, expect, it } from 'vite-plus/test'

import { REF, exprRef, typeRef } from './placeholder.js'

describe('typeRef and exprRef', () => {
  it('stand for a class by its full name, each telling where it is used', () => {
    expect(typeRef('java.time.Instant')).toBe(`${REF}T|java.time.Instant${REF}`)
    expect(exprRef('java.time.Instant')).toBe(`${REF}E|java.time.Instant${REF}`)
  })

  it('are told from text by a character no string literal holds as it is', () => {
    expect(REF).toBe('\0')
  })
})
