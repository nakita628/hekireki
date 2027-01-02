import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { SchemaInvalidError } from './errors.js'
import { readBlocks, readConfig } from './index.js'

// The engine answers in a shape of its own, which this version of hekireki reads. A stand-in
// answers in another, as an engine after it might.
const { getConfig } = vi.hoisted(() => ({ getConfig: vi.fn<(params: string) => string>() }))

vi.mock('@prisma/prisma-schema-wasm', () => ({ get_config: getConfig }))

const FILES = [{ path: 'schema.prisma', content: '' }]

// A block the engine no longer says the file of, beside one as it is today.
const ANSWER = JSON.stringify({
  config: {
    generators: [
      { name: 'zod', provider: { fromEnvVar: null, value: 'hekireki-zod' }, output: null },
      {
        name: 'er',
        provider: { fromEnvVar: null, value: 'hekireki-er' },
        output: null,
        config: {},
        previewFeatures: [],
        sourceFilePath: 'schema.prisma',
      },
    ],
    datasources: [],
  },
  errors: [],
})

describe('readBlocks, of an engine that answers otherwise', () => {
  beforeEach(() => {
    getConfig.mockReset()
  })

  // A generator dropped here would be one `hekireki generate` silently did not run.
  it('fails on a block it cannot read whole, which readConfig leaves out', () => {
    getConfig.mockReturnValue(ANSWER)
    const error = Effect.runSync(Effect.flip(readBlocks(FILES)))
    expect(error).toStrictEqual(
      new SchemaInvalidError({
        message:
          'The blocks of the schema do not read: config.generators.0.config: Invalid input: expected record, received undefined; config.generators.0.previewFeatures: Invalid input: expected array, received undefined; config.generators.0.sourceFilePath: Invalid input: expected string, received undefined',
      }),
    )
    expect(Effect.runSync(readConfig(FILES))).toStrictEqual({
      generators: [
        { provider: { value: 'hekireki-zod' }, output: null },
        { provider: { value: 'hekireki-er' }, output: null },
      ],
      provider: null,
    })
  })

  it('fails with what the engine threw', () => {
    getConfig.mockImplementation(() => {
      throw new Error('unreachable code')
    })
    const error = Effect.runSync(Effect.flip(readBlocks(FILES)))
    expect(error).toStrictEqual(
      new SchemaInvalidError({
        message: 'unreachable code',
      }),
    )
  })
})
