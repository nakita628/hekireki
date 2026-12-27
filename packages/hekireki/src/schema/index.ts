import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import type { GetDMMFError } from '@prisma/get-dmmf'
import { get_config } from '@prisma/prisma-schema-wasm'
import { Effect } from 'effect'
import * as z from 'zod'

import { isDirectory, readDirectory, readFile } from '../file/index.js'
import { errorMessage, issueLines } from '../utils/index.js'
import { SchemaFileError, SchemaInvalidError } from './errors.js'

// A Prisma schema as hekireki generate, hekireki seed, hekireki migrate and Studio read it: the
// files, what Prisma parses them into, and the datasource and generator blocks.

/** One Prisma schema file, as read. */
export type SchemaFile = { readonly path: string; readonly content: string }

/**
 * The schema file, or every `.prisma` file of the directory and the directories below it, in
 * name order: what Prisma reads for a schema directory.
 */
export function readSchemaFiles(schemaPath: string) {
  return Effect.gen(function* () {
    const directory = yield* isDirectory(schemaPath).pipe(
      Effect.mapError(
        () =>
          new SchemaFileError({
            message: `Schema not found: ${schemaPath}\n   Pass --schema <path> pointing at your schema.prisma or a directory of .prisma files.`,
          }),
      ),
    )
    const names = directory
      ? yield* readDirectory(schemaPath, { recursive: true }).pipe(
          Effect.mapError((error) => new SchemaFileError({ message: error.message })),
        )
      : null
    const paths =
      names === null
        ? [schemaPath]
        : names
            .filter((name) => name.endsWith('.prisma'))
            .toSorted()
            .map((name) => path.join(schemaPath, name))
    if (paths.length === 0) {
      return yield* new SchemaFileError({
        message: `No .prisma files found in ${schemaPath}\n   Add a schema.prisma file or pass --schema <path>.`,
      })
    }
    return yield* Effect.forEach(
      paths,
      (file) =>
        readFile(file).pipe(
          Effect.map((content): SchemaFile => ({ path: file, content })),
          Effect.mapError((error) => new SchemaFileError({ message: error.message })),
        ),
      { concurrency: 1 },
    )
  })
}

/** The schema as one text, for the `url` a datasource block may still carry. */
export function schemaText(files: readonly SchemaFile[]) {
  return files.map((file) => file.content).join('\n')
}

export const GeneratorBlock = z
  .object({
    provider: z
      .object({
        value: z.string().meta({ description: 'The provider.', example: 'prisma-client' }),
      })
      .meta({ description: 'The `provider` of the block.', example: { value: 'prisma-client' } }),
    output: z
      .object({
        value: z.string().meta({ description: 'The output path.', example: '../generated' }),
      })
      .nullable()
      .default(null)
      .meta({ description: 'The `output` of the block, or null without one.', example: null }),
  })
  .meta({
    description: 'The `provider` and `output` of one generator block, as `get_config` writes them',
    example: { provider: { value: 'prisma-client' }, output: null },
  })

// What prisma-schema-wasm's get_config hands back: the blocks are kept as they come, each read on
// its own, so one this does not know does not take the others with it.
const PrismaConfig = z
  .object({
    config: z
      .object({
        generators: z.array(z.unknown()).meta({
          description: 'The generator blocks in declaration order.',
          example: [{ provider: { value: 'prisma-client' }, output: null }],
        }),
        datasources: z.array(z.unknown()).meta({
          description: 'The datasource blocks in declaration order.',
          example: [{ provider: 'postgresql' }],
        }),
      })
      .meta({
        description: 'The parsed configuration blocks.',
        example: { generators: [], datasources: [{ provider: 'postgresql' }] },
      }),
  })
  .meta({
    description: 'The get_config result of prisma-schema-wasm',
    example: { config: { generators: [], datasources: [{ provider: 'postgresql' }] } },
  })

const Datasource = z
  .object({
    provider: z.string().meta({ description: 'The declared provider.', example: 'postgresql' }),
  })
  .meta({ description: 'One datasource block', example: { provider: 'postgresql' } })

// What prisma-schema-wasm's get_config says of the files, as the JSON text it answers with. A
// variable `env()` names is left as its name: nothing of the environment is read here.
function configJson(files: readonly SchemaFile[]) {
  return get_config(
    JSON.stringify({
      prismaSchema: files.map((f) => [f.path, f.content]),
      ignoreEnvVarErrors: true,
      env: {},
    }),
  )
}

/** The generator blocks and the first datasource's provider; none of either when Prisma cannot say. */
export function readConfig(files: readonly SchemaFile[]) {
  return Effect.try((): unknown => JSON.parse(configJson(files))).pipe(
    Effect.orElseSucceed(() => null),
    Effect.map((json) => {
      const result = PrismaConfig.safeParse(json)
      if (!result.success) return { generators: [], provider: null }
      const { generators, datasources } = result.data.config
      const datasource = Datasource.safeParse(datasources[0])
      return {
        generators: generators.flatMap((block) => {
          const read = GeneratorBlock.safeParse(block)
          return read.success ? [read.data] : []
        }),
        provider: datasource.success ? datasource.data.provider : null,
      }
    }),
  )
}

// get-dmmf puts the engine's error in Error.message as JSON `{ message }`, coloured for a
// terminal; an older engine sends the text as it is.
const PrismaErrorBody = z
  .object({
    message: z.string().meta({ description: 'The engine message.', example: 'error: ...' }),
  })
  .meta({
    description: 'The JSON body get-dmmf puts in Error.message',
    example: { message: 'error: ...' },
  })

/** Prisma's message for a schema it rejects, as plain text. */
function prismaErrorMessage(raw: string) {
  return Effect.try((): unknown => JSON.parse(raw)).pipe(
    Effect.orElseSucceed(() => null),
    Effect.map((json) => {
      const result = PrismaErrorBody.safeParse(json)
      return stripVTControlCharacters(result.success ? result.data.message : raw).trim()
    }),
  )
}

/** The schema parsed by Prisma: its DMMF, the datasource provider and the generator blocks. */
export function parseSchema(files: readonly SchemaFile[]) {
  return Effect.gen(function* () {
    const result: DMMF.Document | GetDMMFError = getDMMF({
      datamodel: files.map((f): [string, string] => [f.path, f.content]),
    })
    if ('type' in result) {
      return yield* new SchemaInvalidError({
        message: yield* prismaErrorMessage(result.error.message),
      })
    }
    return { dmmf: result, ...(yield* readConfig(files)) }
  })
}

const EnvValue = z
  .union([
    z
      .object({
        fromEnvVar: z.null().meta({
          description: 'No variable: the setting is written out.',
          example: null,
        }),
        value: z.string().meta({ description: 'The text written.', example: '../generated/zod' }),
      })
      .meta({
        description: 'A setting written out as a text',
        example: { fromEnvVar: null, value: '../generated/zod' },
      }),

    z
      .object({
        fromEnvVar: z.string().meta({
          description: 'The variable `env("NAME")` names.',
          example: 'ZOD_OUTPUT',
        }),
        value: z.null().meta({
          description: "Not read here: the variable is the caller's to read.",
          example: null,
        }),
      })
      .meta({
        description: 'A setting written as `env("NAME")`',
        example: { fromEnvVar: 'ZOD_OUTPUT', value: null },
      }),
  ])
  .meta({
    description: 'A setting of a block as written: a text, or the variable `env()` names',
    example: { fromEnvVar: null, value: '../generated/zod' },
  })

const ConfigValue = z.union([z.string(), z.array(z.string())]).meta({
  description: 'A setting of a generator block: a text, which a boolean is written as, or a list.',
  example: 'true',
})

export const GeneratorDeclaration = z
  .object({
    name: z.string().meta({ description: 'The name of the block.', example: 'Hekireki-Zod' }),
    provider: EnvValue.meta({
      description: 'The `provider` of the block.',
      example: { fromEnvVar: null, value: 'hekireki-zod' },
    }),
    output: EnvValue.nullable().meta({
      description: 'The `output` of the block, or null without one.',
      example: { fromEnvVar: null, value: '../generated/zod' },
    }),
    config: z.record(z.string(), ConfigValue).meta({
      description: 'Every other setting of the block, by its name.',
      example: { type: 'true' },
    }),
    previewFeatures: z.array(z.string()).meta({
      description: 'The `previewFeatures` of the block.',
      example: [],
    }),
    sourceFilePath: z.string().meta({
      description: 'The schema file that declares the block.',
      example: '/app/prisma/schema.prisma',
    }),
  })
  .meta({
    description:
      'A generator block whole, as `get_config` writes it: what Prisma hands the generator, before `output` is resolved',
    example: {
      name: 'Hekireki-Zod',
      provider: { fromEnvVar: null, value: 'hekireki-zod' },
      output: { fromEnvVar: null, value: '../generated/zod' },
      config: { type: 'true' },
      previewFeatures: [],
      sourceFilePath: '/app/prisma/schema.prisma',
    },
  })

const DatasourceDeclaration = z
  .object({
    name: z.string().meta({ description: 'The name of the block.', example: 'db' }),
    provider: z
      .enum([
        'mysql',
        'mongodb',
        'sqlite',
        'postgresql',
        'postgres',
        'prisma+postgres',
        'sqlserver',
        'cockroachdb',
      ])
      .meta({ description: 'The `provider` as written.', example: 'postgresql' }),
    activeProvider: z
      .enum(['mysql', 'mongodb', 'sqlite', 'postgresql', 'sqlserver', 'cockroachdb'])
      .meta({ description: 'The connector the provider stands for.', example: 'postgresql' }),
    schemas: z.array(z.string()).meta({
      description: 'The `schemas` of the block, none without the setting.',
      example: [],
    }),
    sourceFilePath: z.string().meta({
      description: 'The schema file that declares the block.',
      example: '/app/prisma/schema.prisma',
    }),
  })
  .meta({
    description: 'A datasource block whole, as `get_config` writes it and Prisma hands a generator',
    example: {
      name: 'db',
      provider: 'postgresql',
      activeProvider: 'postgresql',
      schemas: [],
      sourceFilePath: '/app/prisma/schema.prisma',
    },
  })

const PrismaBlocks = z
  .object({
    config: z
      .object({
        generators: z.array(GeneratorDeclaration).meta({
          description: 'The generator blocks in declaration order.',
          example: [],
        }),
        datasources: z.array(DatasourceDeclaration).meta({
          description: 'The datasource blocks in declaration order.',
          example: [],
        }),
      })
      .meta({
        description: 'The parsed configuration blocks.',
        example: { generators: [], datasources: [] },
      }),
    errors: z
      .array(
        z
          .object({
            message: z.string().meta({
              description: 'What the engine rejects, with the lines it is in.',
              example: 'error: Argument "provider" is missing in generator block "zod".',
            }),
          })
          .meta({
            description: 'One thing the engine rejects in the blocks',
            example: { message: 'error: Argument "provider" is missing in generator block "zod".' },
          }),
      )
      .meta({
        description: 'What the engine rejects in the blocks; it then answers with no block.',
        example: [],
      }),
  })
  .meta({
    description: 'The get_config result of prisma-schema-wasm, every block read whole',
    example: { config: { generators: [], datasources: [] }, errors: [] },
  })

/**
 * The generator and datasource blocks whole, in declaration order: what Prisma hands a generator
 * beside the DMMF, and what `hekireki generate` hands it. Where `readConfig` answers with none or
 * drops a block it cannot read, this fails, with what the engine says of the blocks it rejects: a
 * generator left out here would be one that silently did not run.
 */
export function readBlocks(files: readonly SchemaFile[]) {
  return Effect.gen(function* () {
    const json = yield* Effect.try({
      try: (): unknown => JSON.parse(configJson(files)),
      catch: (error) => new SchemaInvalidError({ message: errorMessage(error) }),
    })
    const result = PrismaBlocks.safeParse(json)
    if (!result.success) {
      return yield* new SchemaInvalidError({
        message: `The blocks of the schema do not read: ${issueLines(result.error.issues).join('; ')}`,
      })
    }
    if (result.data.errors.length > 0) {
      return yield* new SchemaInvalidError({
        message: stripVTControlCharacters(
          result.data.errors.map((rejected) => rejected.message).join('\n'),
        ).trim(),
      })
    }
    return result.data.config
  })
}
