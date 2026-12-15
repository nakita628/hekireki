import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect, Exit } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { docs } from './docs.js'

const dirs: string[] = []

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-docs-'))
  dirs.push(dir)
  return dir
}

const MODEL = {
  name: 'User',
  dbName: null,
  schema: null,
  fields: [
    {
      name: 'id',
      kind: 'scalar',
      isList: false,
      isRequired: true,
      isUnique: false,
      isId: true,
      isReadOnly: false,
      hasDefaultValue: false,
      type: 'Int',
      isGenerated: false,
      isUpdatedAt: false,
    },
  ],
  primaryKey: null,
  uniqueFields: [],
  uniqueIndexes: [],
}

/**
 * The slice of `GeneratorOptions` this generator reads. No datasource: the docs are written
 * without SQL, and nothing reads the schema file.
 */
function run(output: string | null, config: Record<string, string> = {}) {
  const options = {
    generator: {
      isCustomOutput: output !== null,
      output: output === null ? null : { fromEnvVar: null, value: output },
      config,
    },
    datasources: [],
    // The schema as text, which the Drizzle and Kysely queries read the views of.
    datamodel: '',
    dmmf: {
      datamodel: { models: [MODEL], enums: [], types: [], indexes: [] },
      // What Prisma Client gives the model: the queries the docs write for it.
      mappings: {
        modelOperations: [
          {
            model: 'User',
            plural: 'users',
            findMany: 'findManyUser',
            aggregate: 'aggregateUser',
            findUnique: 'findUniqueUser',
            createOne: 'createOneUser',
            updateOne: 'updateOneUser',
            deleteOne: 'deleteOneUser',
          },
        ],
        otherOperations: { read: [], write: [] },
      },
    },
  } as unknown as GeneratorOptions
  return Effect.runPromiseExit(Effect.provide(docs(options), NodeFileSystem.layer))
}

/** The message of a failure, whichever way it failed. */
function failure(exit: Exit.Exit<unknown, { readonly message: string }>) {
  return Exit.isFailure(exit) ? String(exit.cause) : ''
}

describe('docs', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes the README and the ER diagram into the directory output names', async () => {
    const dir = path.join(tmp(), 'docs')
    expect(Exit.isSuccess(await run(dir))).toBe(true)
    // No datasource, so no SQL: the queries are the calls alone.
    const readme = readFileSync(path.join(dir, 'README.md'), 'utf8')
    expect(readme).toBe(`# Schema docs

![ER diagram](er.svg)

## Contents

| Model               | Table  | Description |
| ------------------- | ------ | ----------- |
| [User](#model-User) | \`User\` |             |

## Models

<a id="model-User"></a>

### User

| Field | Type  | Constraints | Default | Description |
| ----- | ----- | ----------- | ------- | ----------- |
| \`id\`  | \`Int\` | PK NOT NULL |         |             |

<details>
<summary>Queries</summary>

**findMany**: Every row

\`\`\`ts
await prisma.user.findMany();
\`\`\`

**count**: How many rows there are

\`\`\`ts
await prisma.user.count();
\`\`\`

**findUnique**: One row by what is unique to it

\`\`\`ts
await prisma.user.findUnique({ where: { id: 1 } });
\`\`\`

**create**: Create a row

\`\`\`ts
await prisma.user.create({ data: { id: 1 } });
\`\`\`

**delete**: Delete a row

\`\`\`ts
await prisma.user.delete({ where: { id: 1 } });
\`\`\`

</details>
`)
    expect(readFileSync(path.join(dir, 'er.svg'), 'utf8'))
      .toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="160" viewBox="0 0 420 160">
<defs>
<pattern id="dots" x="-0.7" y="-0.7" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="0.7" cy="0.7" r="0.7" fill="#d4d4dc"/></pattern>
<filter id="node-shadow" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000000" flood-opacity="0.08"/></filter>
</defs>
<rect x="0" y="0" width="420" height="160" fill="#f7f8fb"/>
<rect x="0" y="0" width="420" height="160" fill="url(#dots)"/>
<g class="model-node"><clipPath id="node-clip-0"><rect x="40" y="40" width="340" height="74" rx="8"/></clipPath><rect x="40" y="40" width="340" height="74" rx="8" fill="#ffffff" stroke="#cfd3e0" filter="url(#node-shadow)"/><rect x="40" y="40" width="340" height="36" fill="#1f2233" clip-path="url(#node-clip-0)"/><text x="50" y="62.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">User</text><g transform="translate(50 89.5) scale(0.46)" fill="none" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="67" y="99.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">id</text><text x="370" y="98.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text></g>
</svg>`)
  })

  // A model with no relation has no diagram of its own, so one left from a run before is stale.
  it('removes the diagram of a model the docs no longer draw', async () => {
    const dir = path.join(tmp(), 'docs')
    mkdirSync(path.join(dir, 'tables'), { recursive: true })
    writeFileSync(path.join(dir, 'tables/Gone.svg'), '<svg/>')
    writeFileSync(path.join(dir, 'tables/notes.txt'), 'kept')
    expect(Exit.isSuccess(await run(dir))).toBe(true)
    expect(existsSync(path.join(dir, 'tables/Gone.svg'))).toBe(false)
    expect(existsSync(path.join(dir, 'tables/notes.txt'))).toBe(true)
  })

  it('draws the diagram in the theme it is given', async () => {
    const light = path.join(tmp(), 'docs')
    const dark = path.join(tmp(), 'docs')
    expect(Exit.isSuccess(await run(light))).toBe(true)
    expect(Exit.isSuccess(await run(dark, { theme: 'dark' }))).toBe(true)
    expect(readFileSync(path.join(dark, 'er.svg'), 'utf8')).not.toBe(
      readFileSync(path.join(light, 'er.svg'), 'utf8'),
    )
  })

  it('says that output is required when there is none', async () => {
    expect(failure(await run(null))).toBe(
      'Cause([Fail(GeneratorConfigError: output is required for Hekireki-Docs. Please specify output in your generator config.)])',
    )
  })

  it('refuses an output that names a file, rather than writing a directory of that name', async () => {
    const output = path.join(tmp(), 'README.md')
    expect(failure(await run(output))).toBe(
      `Cause([Fail(GeneratorConfigError: output for Hekireki-Docs names the directory the docs are written into; "${output}" ends in ".md".)])`,
    )
  })

  it('refuses an option it does not read', async () => {
    expect(failure(await run(path.join(tmp(), 'docs'), { outputs: 'x', nope: '1' }))).toBe(
      'Cause([Fail(GeneratorConfigError: Hekireki-Docs does not read "outputs", "nope"; it takes theme, wireStyle, client, relation, external, externalModule.)])',
    )
  })

  it('refuses a client it does not write queries in', async () => {
    expect(failure(await run(path.join(tmp(), 'docs'), { client: 'typeorm' }))).toBe(
      'Cause([Fail(GeneratorConfigError: client for Hekireki-Docs is "typeorm"; it takes prisma, drizzle, kysely, void.)])',
    )
  })

  it('refuses what describes a Void project beside another client', async () => {
    expect(
      failure(await run(path.join(tmp(), 'docs'), { client: 'drizzle', relation: 'true' })),
    ).toBe(
      'Cause([Fail(GeneratorConfigError: Hekireki-Docs reads "relation" with client "void" only; client is "drizzle".)])',
    )
  })

  it('refuses external tables with no module named for them', async () => {
    expect(
      failure(await run(path.join(tmp(), 'docs'), { client: 'void', external: 'User:userTable' })),
    ).toBe(
      'Cause([Fail(GeneratorConfigError: Hekireki-Docs: `external` needs `externalModule`, the module that exports the tables (externalModule = "@auth-schema").)])',
    )
  })

  // No datasource: the calls are written alone, in the library `client` names, as the Markdown
  // formatter lays them out. A call it breaks over lines is not among those read here.
  it.each([
    [
      'drizzle',
      ['await db.select().from(user);', 'await db.select({ count: count() }).from(user);'],
    ],
    [
      'kysely',
      [
        'await db.selectFrom("User").selectAll().execute();',
        'await db.selectFrom("User").selectAll().where("id", "=", 1).executeTakeFirst();',
      ],
    ],
  ])('writes the queries in %s when client names it', async (client, calls) => {
    const dir = path.join(tmp(), 'docs')
    expect(Exit.isSuccess(await run(dir, { client }))).toBe(true)
    const readme = readFileSync(path.join(dir, 'README.md'), 'utf8')
    expect(
      [...readme.matchAll(/```ts\n(.*)\n```/gu)].map((match) => match[1]).slice(0, 2),
    ).toStrictEqual(calls)
  })

  // The table is the export of the module `externalModule` names, as `db/schema.ts` imports it,
  // and nothing reads it through `db.query`.
  it('writes the queries of a Void project over the tables another module declares', async () => {
    const dir = path.join(tmp(), 'docs')
    const config = { client: 'void', externalModule: '@auth-schema', external: 'User:userTable' }
    expect(Exit.isSuccess(await run(dir, config))).toBe(true)
    const readme = readFileSync(path.join(dir, 'README.md'), 'utf8')
    expect([...readme.matchAll(/```ts\n(.*)\n```/gu)].map((match) => match[1])).toStrictEqual([
      'await db.select().from(userTable);',
      'await db.select({ count: count() }).from(userTable);',
      'await db.insert(userTable).values({ id: 1 });',
      'await db.delete(userTable).where(eq(userTable.id, 1));',
    ])
  })
})
