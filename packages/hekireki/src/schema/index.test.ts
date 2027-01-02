import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { SchemaInvalidError } from './errors.js'
import { parseSchema, readBlocks, readSchemaFiles } from './index.js'

const dirs: string[] = []

/** The schema files of a directory, relative to it, and the models they declare. */
function readModels(dir: string) {
  return Effect.gen(function* () {
    const files = yield* readSchemaFiles(dir)
    const { dmmf } = yield* parseSchema(files)
    return {
      files: files.map((f) => path.relative(dir, f.path)),
      models: dmmf.datamodel.models.map((m) => m.name),
    }
  })
}

// hekireki seed, hekireki migrate and Studio read a schema directory as Prisma does: down through
// its subdirectories, so `User.posts` finds the Post kept in `models/`.
describe('readSchemaFiles', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reads the .prisma files of a directory and its subdirectories', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-schema-'))
    dirs.push(dir)
    mkdirSync(path.join(dir, 'models'))
    writeFileSync(
      path.join(dir, 'main.prisma'),
      'datasource db {\n  provider = "sqlite"\n}\nmodel User {\n  id    Int    @id\n  posts Post[]\n}\n',
    )
    writeFileSync(
      path.join(dir, 'models', 'post.prisma'),
      'model Post {\n  id     Int  @id\n  userId Int\n  user   User @relation(fields: [userId], references: [id])\n}\n',
    )
    const models = await Effect.runPromise(
      readModels(dir).pipe(Effect.provide(NodeFileSystem.layer)),
    )
    expect(models).toStrictEqual({
      files: ['main.prisma', path.join('models', 'post.prisma')],
      models: ['User', 'Post'],
    })
  })
})

describe('readBlocks', () => {
  it('reads every generator block whole and the datasource blocks, in the order they are declared', () => {
    expect(
      Effect.runSync(
        readBlocks([
          {
            path: '/app/prisma/schema/main.prisma',
            content: `generator client {
  provider        = "prisma-client"
  output          = "../../src/generated/prisma"
  previewFeatures = ["views"]
}

generator zod {
  provider = "hekireki-zod"
  output   = env("ZOD_OUTPUT")
  type     = true
  zod      = "mini"
}

datasource db {
  provider = "postgresql"
  schemas  = ["app", "audit"]
}
`,
          },
          {
            path: '/app/prisma/schema/models/user.prisma',
            content: `generator er {
  provider = "hekireki-er"
  outputs  = ["er.md", "er.svg"]
}

model User {
  id Int @id

  @@schema("app")
}
`,
          },
        ]),
      ),
    ).toStrictEqual({
      generators: [
        {
          name: 'client',
          provider: { fromEnvVar: null, value: 'prisma-client' },
          output: { fromEnvVar: null, value: '../../src/generated/prisma' },
          config: {},
          previewFeatures: ['views'],
          sourceFilePath: '/app/prisma/schema/main.prisma',
        },
        {
          name: 'zod',
          provider: { fromEnvVar: null, value: 'hekireki-zod' },
          // A variable is left as its name: reading it is the caller's.
          output: { fromEnvVar: 'ZOD_OUTPUT', value: null },
          config: { type: 'true', zod: 'mini' },
          previewFeatures: [],
          sourceFilePath: '/app/prisma/schema/main.prisma',
        },
        {
          name: 'er',
          provider: { fromEnvVar: null, value: 'hekireki-er' },
          output: null,
          config: { outputs: ['er.md', 'er.svg'] },
          previewFeatures: [],
          sourceFilePath: '/app/prisma/schema/models/user.prisma',
        },
      ],
      datasources: [
        {
          name: 'db',
          provider: 'postgresql',
          activeProvider: 'postgresql',
          schemas: ['app', 'audit'],
          sourceFilePath: '/app/prisma/schema/main.prisma',
        },
      ],
    })
  })

  // The engine reads the blocks apart from the models: a model without a key is parseSchema's
  // to refuse.
  it('reads the blocks of a schema whose models Prisma rejects', () => {
    expect(
      Effect.runSync(
        readBlocks([
          {
            path: 'schema.prisma',
            content:
              'generator zod {\n  provider = "hekireki-zod"\n}\n\nmodel User {\n  name String\n}\n',
          },
        ]),
      ),
    ).toStrictEqual({
      generators: [
        {
          name: 'zod',
          provider: { fromEnvVar: null, value: 'hekireki-zod' },
          output: null,
          config: {},
          previewFeatures: [],
          sourceFilePath: 'schema.prisma',
        },
      ],
      datasources: [],
    })
  })

  it('fails with what the engine says of a block it rejects', () => {
    const error = Effect.runSync(
      Effect.flip(
        readBlocks([{ path: 'schema.prisma', content: 'generator zod {\n  output = "zod"\n}\n' }]),
      ),
    )
    expect(error).toStrictEqual(
      new SchemaInvalidError({
        message:
          'error: Argument "provider" is missing in generator block "zod".\n  -->  schema.prisma:1\n   | \n   | \n 1 | generator zod {\n 2 |   output = "zod"\n 3 | }\n   |',
      }),
    )
  })
})
