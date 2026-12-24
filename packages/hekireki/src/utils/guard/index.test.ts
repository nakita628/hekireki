import { describe, expect, it } from 'vite-plus/test'

import { hasMethods, isObject, isReadonlyArray, isRecord } from './index.js'

describe('isReadonlyArray', () => {
  it.each([
    [['a', 'b'], true],
    [[], true],
    // A default DMMF carries as a function call is no list, and neither is what only has a length.
    [{ name: 'now', args: [] }, false],
    [{ length: 0 }, false],
    ['text', false],
    [undefined, false],
  ])('%j: %s', (value, expected) => {
    expect(isReadonlyArray(value)).toBe(expected)
  })
})

describe('isObject', () => {
  it.each([
    [{}, true],
    [[], true],
    [new Date(0), true],
    [null, false],
    [undefined, false],
    ['text', false],
    [1, false],
  ])('%j: %s', (value, expected) => {
    expect(isObject(value)).toBe(expected)
  })
})

describe('hasMethods', () => {
  it('finds a function an object has of its own or inherits', () => {
    expect(hasMethods({ query: () => [] }, ['query'])).toBe(true)
    expect(hasMethods(new Map(), ['get', 'set'])).toBe(true)
  })

  it('asks for every one of the names, and for functions', () => {
    expect(hasMethods({ query: () => [] }, ['query', 'close'])).toBe(false)
    expect(hasMethods({ query: 'SELECT 1' }, ['query'])).toBe(false)
  })

  it('is false for what is no object', () => {
    expect(hasMethods(null, ['query'])).toBe(false)
    expect(hasMethods('text', ['trim'])).toBe(false)
  })
})

describe('isRecord', () => {
  it.each([
    [{}, true],
    [{ id: 1 }, true],
    [[], false],
    [null, false],
    ['text', false],
  ])('%j: %s', (value, expected) => {
    expect(isRecord(value)).toBe(expected)
  })
})
