import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { ConfigProvider, Effect, Layer } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { GeneratorConfigError } from '../core/errors.js'
import { SchemaFileError, SchemaInvalidError } from '../schema/errors.js'
import { generateBanner, runGenerate } from './index.js'

const dirs: string[] = []

/** A project of its own, with the files given by their path in it. */
function project(files: Readonly<Record<string, string>>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-generate-'))
  dirs.push(dir)
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), content)
  }
  return dir
}

/** `hekireki generate` run in `cwd`, in an environment of the variables given and no others. */
function generate(input: {
  readonly cwd: string
  readonly schemaPath: string
  readonly only?: readonly string[]
  readonly env?: Readonly<Record<string, string>>
}) {
  return runGenerate({
    schemaPath: input.schemaPath,
    cwd: input.cwd,
    only: input.only ?? [],
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        NodeFileSystem.layer,
        ConfigProvider.layer(ConfigProvider.fromEnvRecord({ ...input.env })),
      ),
    ),
  )
}

const DATASOURCE = `datasource db {
  provider = "postgresql"
}
`

const USER = `model User {
  id   Int    @id
  name String
}
`

const ZOD = `import * as z from 'zod'

export const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
})
`

const ER = `\`\`\`mermaid
erDiagram
    User {
        int id PK
        string name
    }
\`\`\``

describe('runGenerate', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('runs the hekireki blocks in the order they are declared, and leaves the block of another provider', async () => {
    const dir = project({
      'prisma/schema.prisma': `generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

generator zod {
  provider = "hekireki-zod"
  output   = "../src/zod"
}

generator er {
  provider = "hekireki-er"
  output   = "../docs/er.md"
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(
      generate({ cwd: dir, schemaPath: 'prisma/schema.prisma' }),
    )
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'prisma/schema.prisma'),
      generators: [
        { name: 'zod', prettyName: 'Hekireki-Zod', output: path.join(dir, 'src/zod'), error: null },
        {
          name: 'er',
          prettyName: 'Hekireki-ER',
          output: path.join(dir, 'docs/er.md'),
          error: null,
        },
      ],
      skipped: [{ name: 'client', provider: 'prisma-client' }],
    })
    expect(readFileSync(path.join(dir, 'src/zod/index.ts'), 'utf8')).toBe(ZOD)
    expect(readFileSync(path.join(dir, 'docs/er.md'), 'utf8')).toBe(ER)
    expect(existsSync(path.join(dir, 'src/generated'))).toBe(false)
  })

  // Prisma resolves `output` from the directory of the file the block is in, not from the
  // schema directory it was pointed at.
  it('resolves an output from the file that declares its block, down a schema directory', async () => {
    const dir = project({
      'prisma/schema/main.prisma': `generator zod {
  provider = "hekireki-zod"
  output   = "../zod"
}

${DATASOURCE}`,
      'prisma/schema/models/user.prisma': `generator er {
  provider = "hekireki-er"
  output   = "er.md"
}

${USER}`,
    })
    const report = await Effect.runPromise(generate({ cwd: dir, schemaPath: 'prisma/schema' }))
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'prisma/schema'),
      generators: [
        {
          name: 'zod',
          prettyName: 'Hekireki-Zod',
          output: path.join(dir, 'prisma/zod'),
          error: null,
        },
        {
          name: 'er',
          prettyName: 'Hekireki-ER',
          output: path.join(dir, 'prisma/schema/models/er.md'),
          error: null,
        },
      ],
      skipped: [],
    })
    expect(readFileSync(path.join(dir, 'prisma/zod/index.ts'), 'utf8')).toBe(ZOD)
    expect(readFileSync(path.join(dir, 'prisma/schema/models/er.md'), 'utf8')).toBe(ER)
  })

  it('runs the blocks named and no other', async () => {
    const dir = project({
      'schema.prisma': `generator zod {
  provider = "hekireki-zod"
  output   = "zod"
}

generator er {
  provider = "hekireki-er"
  output   = "er.md"
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(
      generate({ cwd: dir, schemaPath: 'schema.prisma', only: ['er'] }),
    )
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'schema.prisma'),
      generators: [
        { name: 'er', prettyName: 'Hekireki-ER', output: path.join(dir, 'er.md'), error: null },
      ],
      skipped: [],
    })
    expect(existsSync(path.join(dir, 'zod'))).toBe(false)
  })

  it('refuses a name no block has, and says which names there are', async () => {
    const dir = project({
      'schema.prisma': `generator zod {
  provider = "hekireki-zod"
  output   = "zod"
}

${DATASOURCE}
${USER}`,
    })
    const error = await Effect.runPromise(
      Effect.flip(generate({ cwd: dir, schemaPath: 'schema.prisma', only: ['zod', 'er'] })),
    )
    expect(error).toStrictEqual(
      new GeneratorConfigError({
        message: `No generator named "er" in ${path.join(dir, 'schema.prisma')}.\n   The schema declares: zod.`,
      }),
    )
    expect(existsSync(path.join(dir, 'zod'))).toBe(false)
  })

  it('refuses a name where the schema declares no generator, and says so', async () => {
    const dir = project({ 'schema.prisma': `${DATASOURCE}\n${USER}` })
    const error = await Effect.runPromise(
      Effect.flip(generate({ cwd: dir, schemaPath: 'schema.prisma', only: ['zod'] })),
    )
    expect(error).toStrictEqual(
      new GeneratorConfigError({
        message: `No generator named "zod" in ${path.join(dir, 'schema.prisma')}.\n   The schema declares no generator.`,
      }),
    )
  })

  // A block without `output` is handed the directory of its file, as Prisma hands it, and
  // Hekireki-Zod refuses to write there.
  it('reports the block that fails, and runs the ones after it', async () => {
    const dir = project({
      'prisma/schema.prisma': `generator zod {
  provider = "hekireki-zod"
}

generator er {
  provider = "hekireki-er"
  output   = "er.md"
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(
      generate({ cwd: dir, schemaPath: 'prisma/schema.prisma' }),
    )
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'prisma/schema.prisma'),
      generators: [
        {
          name: 'zod',
          prettyName: 'Hekireki-Zod',
          output: null,
          error:
            'output is required for Hekireki-Zod. Please specify output in your generator config.',
        },
        {
          name: 'er',
          prettyName: 'Hekireki-ER',
          output: path.join(dir, 'prisma/er.md'),
          error: null,
        },
      ],
      skipped: [],
    })
    expect(readFileSync(path.join(dir, 'prisma/er.md'), 'utf8')).toBe(ER)
  })

  // The files of `outputs` are from the directory the block is handed in place of an `output`:
  // the one of its file.
  it('runs a block that names its files in outputs, and reports no output of it', async () => {
    const dir = project({
      'prisma/schema.prisma': `generator er {
  provider = "hekireki-er"
  outputs  = ["../docs/er.md", "er.dbml"]
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(
      generate({ cwd: dir, schemaPath: 'prisma/schema.prisma' }),
    )
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'prisma/schema.prisma'),
      generators: [{ name: 'er', prettyName: 'Hekireki-ER', output: null, error: null }],
      skipped: [],
    })
    expect(readFileSync(path.join(dir, 'docs/er.md'), 'utf8')).toBe(ER)
    expect(readFileSync(path.join(dir, 'prisma/er.dbml'), 'utf8')).toBe(
      'Table User {\n  id Int [pk]\n  name String [not null]\n}',
    )
  })

  it('says so of a provider that is named as its own and is none of its generators', async () => {
    const dir = project({
      'schema.prisma': `generator json {
  provider = "hekireki-json-schema"
  output   = "json"
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(generate({ cwd: dir, schemaPath: 'schema.prisma' }))
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'schema.prisma'),
      generators: [
        {
          name: 'json',
          // No generator to name it by: the block is named as the schema names it.
          prettyName: 'json',
          output: path.join(dir, 'json'),
          error:
            "hekireki-json-schema is not a generator of this hekireki: check the provider's spelling, or update hekireki.",
        },
      ],
      skipped: [],
    })
  })

  it('takes a provider behind a runner, and one written as a path to the binary', async () => {
    const dir = project({
      'schema.prisma': `generator zod {
  provider = "npx hekireki-zod"
  output   = "zod"
}

generator er {
  provider = "./node_modules/.bin/hekireki-er"
  output   = "er.md"
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(generate({ cwd: dir, schemaPath: 'schema.prisma' }))
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'schema.prisma'),
      generators: [
        { name: 'zod', prettyName: 'Hekireki-Zod', output: path.join(dir, 'zod'), error: null },
        { name: 'er', prettyName: 'Hekireki-ER', output: path.join(dir, 'er.md'), error: null },
      ],
      skipped: [],
    })
  })

  // Prisma reads the provider of a block from the variable it names, and so does this.
  it('reads a provider from the variable its block names, and runs it or leaves it by what it reads', async () => {
    const dir = project({
      'schema.prisma': `generator zod {
  provider = env("ZOD_GENERATOR")
  output   = "zod"
}

generator client {
  provider = env("CLIENT_GENERATOR")
  output   = "client"
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(
      generate({
        cwd: dir,
        schemaPath: 'schema.prisma',
        env: { ZOD_GENERATOR: 'hekireki-zod', CLIENT_GENERATOR: 'prisma-client' },
      }),
    )
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'schema.prisma'),
      generators: [
        { name: 'zod', prettyName: 'Hekireki-Zod', output: path.join(dir, 'zod'), error: null },
      ],
      skipped: [{ name: 'client', provider: 'prisma-client' }],
    })
    expect(readFileSync(path.join(dir, 'zod/index.ts'), 'utf8')).toBe(ZOD)
  })

  // Prisma refuses the whole run on it. Here it is the block's own failure: nothing says whose
  // generator it is, and the blocks that can be read are run.
  it('fails the block whose provider names a variable that is not set, and runs the others', async () => {
    const dir = project({
      'schema.prisma': `generator zod {
  provider = env("ZOD_GENERATOR")
  output   = "zod"
}

generator er {
  provider = "hekireki-er"
  output   = "er.md"
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(generate({ cwd: dir, schemaPath: 'schema.prisma' }))
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'schema.prisma'),
      generators: [
        {
          name: 'zod',
          prettyName: 'zod',
          output: null,
          error: 'provider names the environment variable ZOD_GENERATOR, which is not set.',
        },
        { name: 'er', prettyName: 'Hekireki-ER', output: path.join(dir, 'er.md'), error: null },
      ],
      skipped: [],
    })
    expect(existsSync(path.join(dir, 'zod'))).toBe(false)
    expect(readFileSync(path.join(dir, 'er.md'), 'utf8')).toBe(ER)
  })

  it('reads an output from the variable its block names', async () => {
    const dir = project({
      'prisma/schema.prisma': `generator er {
  provider = "hekireki-er"
  output   = env("ER_OUTPUT")
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(
      generate({
        cwd: dir,
        schemaPath: 'prisma/schema.prisma',
        env: { ER_OUTPUT: '../docs/er.md' },
      }),
    )
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'prisma/schema.prisma'),
      generators: [
        {
          name: 'er',
          prettyName: 'Hekireki-ER',
          output: path.join(dir, 'docs/er.md'),
          error: null,
        },
      ],
      skipped: [],
    })
    expect(readFileSync(path.join(dir, 'docs/er.md'), 'utf8')).toBe(ER)
  })

  it('fails the block whose output names a variable that is not set', async () => {
    const dir = project({
      'schema.prisma': `generator er {
  provider = "hekireki-er"
  output   = env("ER_OUTPUT")
}

${DATASOURCE}
${USER}`,
    })
    const report = await Effect.runPromise(generate({ cwd: dir, schemaPath: 'schema.prisma' }))
    expect(report).toStrictEqual({
      schemaPath: path.join(dir, 'schema.prisma'),
      generators: [
        {
          name: 'er',
          prettyName: 'Hekireki-ER',
          output: null,
          error: 'output names the environment variable ER_OUTPUT, which is not set.',
        },
      ],
      skipped: [],
    })
  })

  it('fails where the schema has no hekireki generator, saying how to add one', async () => {
    const dir = project({ 'schema.prisma': `${DATASOURCE}\n${USER}` })
    const error = await Effect.runPromise(
      Effect.flip(generate({ cwd: dir, schemaPath: 'schema.prisma' })),
    )
    expect(error).toStrictEqual(
      new GeneratorConfigError({
        message: `No hekireki generator to run in ${path.join(dir, 'schema.prisma')}.\n   Add a generator block whose provider is one of hekireki's, such as "hekireki-zod": the README lists them.`,
      }),
    )
  })

  it('fails where the blocks named are all of another provider, saying whose they are', async () => {
    const dir = project({
      'schema.prisma': `generator client {
  provider = "prisma-client"
  output   = "client"
}

generator zod {
  provider = "hekireki-zod"
  output   = "zod"
}

${DATASOURCE}
${USER}`,
    })
    const error = await Effect.runPromise(
      Effect.flip(generate({ cwd: dir, schemaPath: 'schema.prisma', only: ['client'] })),
    )
    expect(error).toStrictEqual(
      new GeneratorConfigError({
        message: `No hekireki generator to run in ${path.join(dir, 'schema.prisma')}.\n   Left to prisma generate: client (prisma-client).`,
      }),
    )
    expect(existsSync(path.join(dir, 'zod'))).toBe(false)
  })

  it('fails with what Prisma says of a schema it rejects, before anything is written', async () => {
    const dir = project({
      'schema.prisma': `generator zod {
  provider = "hekireki-zod"
  output   = "zod"
}

${DATASOURCE}
model User {
  name String
}
`,
    })
    const error = await Effect.runPromise(
      Effect.flip(generate({ cwd: dir, schemaPath: 'schema.prisma' })),
    )
    expect(error).toStrictEqual(
      new SchemaInvalidError({
        message: `error: Error validating model "User": Each model must have at least one unique criteria that has only required fields. Either mark a single field with \`@id\`, \`@unique\` or add a multi field criterion with \`@@id([])\` or \`@@unique([])\` to the model.\n  -->  ${path.join(dir, 'schema.prisma')}:10\n   | \n 9 | \n10 | model User {\n11 |   name String\n12 | }\n   | \n\nValidation Error Count: 1`,
      }),
    )
    expect(existsSync(path.join(dir, 'zod'))).toBe(false)
  })

  it('names a schema that is not there', async () => {
    const dir = project({})
    const error = await Effect.runPromise(
      Effect.flip(generate({ cwd: dir, schemaPath: 'prisma/schema.prisma' })),
    )
    expect(error).toStrictEqual(
      new SchemaFileError({
        message: `Schema not found: ${path.join(dir, 'prisma/schema.prisma')}\n   Pass --schema <path> pointing at your schema.prisma or a directory of .prisma files.`,
      }),
    )
  })
})

describe('generateBanner', () => {
  it('lists each generator with where it wrote, from the working directory, and the blocks left to Prisma', () => {
    expect(
      generateBanner(
        {
          schemaPath: '/app/prisma/schema.prisma',
          generators: [
            { name: 'zod', prettyName: 'Hekireki-Zod', output: '/app/src/zod', error: null },
            { name: 'er', prettyName: 'Hekireki-ER', output: '/app/docs/er.md', error: null },
          ],
          skipped: [
            { name: 'client', provider: 'prisma-client' },
            { name: 'json', provider: 'prisma-json-types-generator' },
          ],
        },
        '/app',
      ),
    ).toBe(`⚡️ Ran 2 generators
   Schema: /app/prisma/schema.prisma
   ✓ Hekireki-Zod to src/zod
   ✓ Hekireki-ER to docs/er.md
   Left to prisma generate: client (prisma-client), json (prisma-json-types-generator)`)
  })

  it('counts the failures, and keeps the lines of a message under their generator', () => {
    expect(
      generateBanner(
        {
          schemaPath: '/app/schema.prisma',
          generators: [
            {
              name: 'gorm',
              prettyName: 'Hekireki-GORM',
              output: '/app/models',
              error: 'Hekireki-GORM cannot write this schema:\n  - a model has no key',
            },
            { name: 'zod', prettyName: 'Hekireki-Zod', output: '/app/zod', error: null },
          ],
          skipped: [],
        },
        '/app',
      ),
    ).toBe(`⚡️ Ran 2 generators, 1 failed
   Schema: /app/schema.prisma
   ✗ Hekireki-GORM: Hekireki-GORM cannot write this schema:
       - a model has no key
   ✓ Hekireki-Zod to zod`)
  })

  it('shows an output outside the working directory whole, and the working directory itself as a dot', () => {
    expect(
      generateBanner(
        {
          schemaPath: '/app/schema.prisma',
          generators: [
            { name: 'er', prettyName: 'Hekireki-ER', output: '/srv/docs/er.md', error: null },
            { name: 'docs', prettyName: 'Hekireki-Docs', output: '/app', error: null },
          ],
          skipped: [],
        },
        '/app',
      ),
    ).toBe(`⚡️ Ran 2 generators
   Schema: /app/schema.prisma
   ✓ Hekireki-ER to /srv/docs/er.md
   ✓ Hekireki-Docs to .`)
  })

  // Hekireki-ER names its files in `outputs`: the directory it is handed in place of an
  // `output` is not where they went.
  it('names a generator alone where its block writes no output', () => {
    expect(
      generateBanner(
        {
          schemaPath: '/app/schema.prisma',
          generators: [{ name: 'er', prettyName: 'Hekireki-ER', output: null, error: null }],
          skipped: [],
        },
        '/app',
      ),
    ).toBe(`⚡️ Ran 1 generator
   Schema: /app/schema.prisma
   ✓ Hekireki-ER`)
  })

  // A block that fails before its generator is known goes by the name the schema gives it.
  it('names a block by its own name where no generator is known for it', () => {
    expect(
      generateBanner(
        {
          schemaPath: '/app/schema.prisma',
          generators: [
            {
              name: 'zod',
              prettyName: 'zod',
              output: null,
              error: 'provider names the environment variable ZOD_GENERATOR, which is not set.',
            },
          ],
          skipped: [],
        },
        '/app',
      ),
    ).toBe(`⚡️ Ran 1 generator, 1 failed
   Schema: /app/schema.prisma
   ✗ zod: provider names the environment variable ZOD_GENERATOR, which is not set.`)
  })

  it('says one generator in the singular', () => {
    expect(
      generateBanner(
        {
          schemaPath: '/app/schema.prisma',
          generators: [
            { name: 'zod', prettyName: 'Hekireki-Zod', output: '/app/zod', error: null },
          ],
          skipped: [],
        },
        '/app',
      ),
    ).toBe(`⚡️ Ran 1 generator
   Schema: /app/schema.prisma
   ✓ Hekireki-Zod to zod`)
  })
})
