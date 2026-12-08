import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { generateDefaults } from './defaults.js'

describe('generateDefaults', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('makes an id of each kind, the time for now, and the literal as it is', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-01-15T10:30:00.000Z') })
    const values = await Effect.runPromise(
      generateDefaults({
        fields: [
          { name: 'id', generator: { kind: 'uuid', version: 7 } },
          { name: 'legacy', generator: { kind: 'uuid', version: 4 } },
          { name: 'token', generator: { kind: 'cuid', version: 1 } },
          { name: 'handle', generator: { kind: 'cuid', version: 2 } },
          { name: 'slug', generator: { kind: 'nanoid', length: 10 } },
          { name: 'code', generator: { kind: 'nanoid', length: null } },
          { name: 'order', generator: { kind: 'ulid' } },
          { name: 'createdAt', generator: { kind: 'now' } },
          { name: 'tags', generator: { kind: 'literal', value: '[]' } },
        ],
      }),
    )
    expect(Object.keys(values)).toStrictEqual([
      'id',
      'legacy',
      'token',
      'handle',
      'slug',
      'code',
      'order',
      'createdAt',
      'tags',
    ])
    // The time is the clock's; the rest of an id is drawn at random.
    expect(values['id']).toHaveLength(36)
    expect(values['id']?.slice(0, 15)).toBe('018d0cab-c440-7')
    expect(values['legacy']).toHaveLength(36)
    expect(values['legacy']?.slice(14, 15)).toBe('4')
    expect(values['token']).toHaveLength(25)
    // cspell:ignore clresa
    expect(values['token']?.slice(0, 9)).toBe('clresa6o0')
    expect(values['handle']).toHaveLength(24)
    expect(values['slug']).toHaveLength(10)
    expect(values['code']).toHaveLength(21)
    expect(values['order']).toHaveLength(26)
    expect(values['order']?.slice(0, 10)).toBe('01HM6AQH20')
    expect(values['createdAt']).toBe('2024-01-15T10:30:00.000Z')
    expect(values['tags']).toBe('[]')
  })

  it('makes nothing for no fields', async () => {
    expect(await Effect.runPromise(generateDefaults({ fields: [] }))).toStrictEqual({})
  })
})
