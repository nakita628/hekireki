import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { enginesVersion } from '@prisma/engines'
import type { GeneratorOptions } from '@prisma/generator-helper'
import { ConfigProvider, Effect, Layer } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { runGenerate } from './index.js'

// The two generators are stand-ins that keep what they are handed, so the options can be read.
const { handed } = vi.hoisted(() => ({ handed: [] as GeneratorOptions[] }))

vi.mock('../core/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  GENERATORS: {
    zod: {
      prettyName: 'Hekireki-Zod',
      handler: (options: GeneratorOptions) =>
        Effect.sync(() => {
          handed.push(options)
        }),
    },
    er: {
      prettyName: 'Hekireki-ER',
      handler: (options: GeneratorOptions) =>
        Effect.sync(() => {
          handed.push(options)
        }),
    },
  },
}))

const dirs: string[] = []

/** What a generator was handed, the DMMF apart: by its parts and the models it holds. */
function handedTo({ dmmf, ...options }: GeneratorOptions) {
  return {
    options,
    dmmf: {
      keys: Object.keys(dmmf),
      models: dmmf.datamodel.models.map((model) => ({
        name: model.name,
        documentation: model.documentation,
      })),
    },
  }
}

const MAIN = `generator a {
  provider = "hekireki-zod"
  output   = "../out/a"
  type     = "true"
  list     = ["x", "y"]
  flag     = true
}

generator b {
  provider = "hekireki-zod"
  output   = env("B_OUT")
}

generator c {
  provider = "hekireki-zod"
}

datasource db {
  provider = "postgresql"
}
`

const USER = `generator d {
  provider = "hekireki-er"
  output   = "./d-out"
}

/// A user.
model User {
  id Int @id
}

generator e {
  provider = "hekireki-er"
}
`

// The expected options are what `prisma generate` (Prisma CLI 8.1.0-dev.9) handed a generator
// that writes its options down, for these two files and `B_OUT=../out/b`. One thing differs:
// Prisma names the platform of its engines in `binaryTargets`
// (`{ fromEnvVar: null, value: 'linux-arm64-openssl-3.0.x', native: true }`), which no generator
// of hekireki reads, and which is left empty here.
describe('the options hekireki generate hands a generator', () => {
  afterEach(() => {
    handed.length = 0
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('are the ones prisma generate hands it, every block in the order it is declared', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-generate-options-'))
    dirs.push(dir)
    const main = path.join(dir, 'prisma/schema/main.prisma')
    const user = path.join(dir, 'prisma/schema/models/user.prisma')
    mkdirSync(path.dirname(user), { recursive: true })
    writeFileSync(main, MAIN)
    writeFileSync(user, USER)

    await Effect.runPromise(
      runGenerate({ schemaPath: 'prisma/schema', cwd: dir, only: [] }).pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeFileSystem.layer,
            ConfigProvider.layer(ConfigProvider.fromEnvRecord({ B_OUT: '../out/b' })),
          ),
        ),
      ),
    )

    expect(handed.map((options) => options.generator.name)).toStrictEqual(['a', 'b', 'c', 'd', 'e'])
    // The first generator's.
    expect(handed.slice(0, 1).map((options) => handedTo(options))).toStrictEqual([
      {
        options: {
          generator: {
            name: 'a',
            provider: { fromEnvVar: null, value: 'hekireki-zod' },
            output: { value: path.join(dir, 'prisma/out/a'), fromEnvVar: null },
            // A setting is text or a list of texts, a boolean among them.
            config: { type: 'true', list: ['x', 'y'], flag: 'true' },
            binaryTargets: [],
            previewFeatures: [],
            sourceFilePath: main,
            isCustomOutput: true,
          },
          otherGenerators: [
            {
              name: 'b',
              provider: { fromEnvVar: null, value: 'hekireki-zod' },
              // The variable is read, and its value resolved as a literal would be.
              output: { value: path.join(dir, 'prisma/out/b'), fromEnvVar: null },
              config: {},
              binaryTargets: [],
              previewFeatures: [],
              sourceFilePath: main,
              isCustomOutput: true,
            },
            {
              name: 'c',
              provider: { fromEnvVar: null, value: 'hekireki-zod' },
              // Without an `output`: the directory of the file, and no `isCustomOutput`.
              output: { value: path.join(dir, 'prisma/schema'), fromEnvVar: null },
              config: {},
              binaryTargets: [],
              previewFeatures: [],
              sourceFilePath: main,
            },
            {
              name: 'd',
              provider: { fromEnvVar: null, value: 'hekireki-er' },
              // From the directory of the file that declares the block, not from the schema's.
              output: { value: path.join(dir, 'prisma/schema/models/d-out'), fromEnvVar: null },
              config: {},
              binaryTargets: [],
              previewFeatures: [],
              sourceFilePath: user,
              isCustomOutput: true,
            },
            {
              name: 'e',
              provider: { fromEnvVar: null, value: 'hekireki-er' },
              output: { value: path.join(dir, 'prisma/schema/models'), fromEnvVar: null },
              config: {},
              binaryTargets: [],
              previewFeatures: [],
              sourceFilePath: user,
            },
          ],
          schemaPath: path.join(dir, 'prisma/schema'),
          datasources: [
            {
              name: 'db',
              provider: 'postgresql',
              activeProvider: 'postgresql',
              schemas: [],
              sourceFilePath: main,
            },
          ],
          datamodel: `${MAIN}\n${USER}`,
          version: enginesVersion,
          allowNoModels: true,
        },
        dmmf: {
          keys: ['datamodel', 'schema', 'mappings'],
          models: [{ name: 'User', documentation: 'A user.' }],
        },
      },
    ])
  })

  // Captured from `prisma generate` the same way, with `GEN` set to the generator's command:
  // Prisma reads the variable to find the generator, and hands the block as it is written.
  it('hands a provider written as env() as it is written', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-generate-options-'))
    dirs.push(dir)
    const schema = path.join(dir, 'schema.prisma')
    writeFileSync(
      schema,
      'generator p {\n  provider = env("GEN")\n  output   = "out"\n}\n\nmodel User {\n  id Int @id\n}\n',
    )

    await Effect.runPromise(
      runGenerate({ schemaPath: 'schema.prisma', cwd: dir, only: [] }).pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeFileSystem.layer,
            ConfigProvider.layer(ConfigProvider.fromEnvRecord({ GEN: 'npx hekireki-zod' })),
          ),
        ),
      ),
    )

    expect(handed.map((options) => options.generator)).toStrictEqual([
      {
        name: 'p',
        provider: { fromEnvVar: 'GEN', value: null },
        output: { value: path.join(dir, 'out'), fromEnvVar: null },
        config: {},
        binaryTargets: [],
        previewFeatures: [],
        sourceFilePath: schema,
        isCustomOutput: true,
      },
    ])
  })
})
