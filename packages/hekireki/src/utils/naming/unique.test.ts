import { describe, expect, it } from 'vite-plus/test'

import { allocate, uniqueName } from './unique.js'

describe('uniqueName', () => {
  it('keeps a free name', () => {
    expect(uniqueName('Tag', () => false)).toBe('Tag')
  })

  it('numbers a taken one from 1, as the scaffolder does', () => {
    const taken = new Set(['Tag', 'Tag1'])
    expect(uniqueName('Tag', (name) => taken.has(name))).toBe('Tag2')
  })
})

describe('allocate', () => {
  it('gives each key its candidate, numbered where one before it has the name', () => {
    expect(
      allocate(
        [
          { key: 'a', candidate: 'Tag' },
          { key: 'b', candidate: 'Tag' },
          { key: 'c', candidate: 'Post' },
          { key: 'd', candidate: 'Tag' },
        ],
        [],
        (name) => name,
      ),
    ).toStrictEqual(
      new Map([
        ['a', 'Tag'],
        ['b', 'Tag1'],
        ['c', 'Post'],
        ['d', 'Tag2'],
      ]),
    )
  })

  it('numbers a candidate that is reserved', () => {
    expect(allocate([{ key: 'a', candidate: 'class' }], ['class'], (name) => name)).toStrictEqual(
      new Map([['a', 'class1']]),
    )
  })

  it('takes two names for one where the target does not tell their case apart', () => {
    const candidates = [
      { key: 'a', candidate: 'userId' },
      { key: 'b', candidate: 'UserID' },
    ]
    expect(allocate(candidates, [], (name) => name)).toStrictEqual(
      new Map([
        ['a', 'userId'],
        ['b', 'UserID'],
      ]),
    )
    expect(allocate(candidates, [], (name) => name.toLowerCase())).toStrictEqual(
      new Map([
        ['a', 'userId'],
        ['b', 'UserID1'],
      ]),
    )
  })
})
