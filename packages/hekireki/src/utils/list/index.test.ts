import { describe, expect, it } from 'vite-plus/test'

import { chunks, compareCodeUnits, indexByName, isSameList, itemsNamed, nonNull } from './index.js'

describe('isSameList', () => {
  it.each([
    [['a', 'b'], ['a', 'b'], true],
    [['a', 'b'], ['b', 'a'], false],
    [['a'], ['a', 'b'], false],
    [[], [], true],
  ])('%j and %j: %s', (left, right, expected) => {
    expect(isSameList(left, right)).toBe(expected)
  })
})

describe('chunks', () => {
  it('cuts the items into runs of at most the size, in order', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toStrictEqual([[1, 2], [3, 4], [5]])
    expect(chunks([1, 2], 5)).toStrictEqual([[1, 2]])
    expect(chunks([], 3)).toStrictEqual([])
  })
})

describe('indexByName and itemsNamed', () => {
  const id = { name: 'id', type: 'Int' }
  const email = { name: 'email', type: 'String' }
  const byName = indexByName([id, email])

  it('finds an item by its name', () => {
    expect(byName.get('email')).toBe(email)
    expect(byName.get('missing')).toBeUndefined()
  })

  it('takes the items in the order they are named, and leaves out a name that has none', () => {
    expect(itemsNamed(['email', 'missing', 'id'], byName)).toStrictEqual([email, id])
  })
})

describe('nonNull', () => {
  it('is the one value, or nothing for null', () => {
    expect(nonNull('a')).toStrictEqual(['a'])
    expect(nonNull(0)).toStrictEqual([0])
    expect(nonNull(null)).toStrictEqual([])
  })
})

describe('compareCodeUnits', () => {
  it('sorts upper case before lower case, and by neither locale nor length', () => {
    expect(
      ['b', 'a10', 'a2', 'Z', '_', 'é'].toSorted((a, b) => compareCodeUnits(a, b)),
    ).toStrictEqual(['Z', '_', 'a10', 'a2', 'b', 'é'])
    expect(compareCodeUnits('a', 'a')).toBe(0)
  })
})
