import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

import { createStudioApp } from '../app.js'
import {
  createProjectClient,
  createStudioState,
  createTypeChecker,
  disconnectedDatabase,
} from '../services/index.js'
import { loadSnapshot } from '../usecases/index.js'

// A field of a JSON body, and a list field as an array (empty where it is not one).
function fieldOf(json: unknown, key: string): unknown {
  return typeof json === 'object' && json !== null ? Reflect.get(json, key) : undefined
}

function listOf(json: unknown, key: string): any[] {
  const value = fieldOf(json, key)
  return Array.isArray(value) ? value : []
}

// The Prisma Client page against a client `prisma generate` really wrote, on a real SQLite file:
// what Studio shows is what Prisma Client does, so this is where a Prisma release that changes
// its query events, its generated files or its types shows up. The project is a temporary
// directory whose node_modules links the packages a project would install: @prisma/client, the
// SQLite driver adapter, and TypeScript 5 (the line with a language service API).

const PACKAGE = path.resolve(import.meta.dirname, '../../../..')
const ROOT = path.resolve(PACKAGE, '../..')
const PRISMA = path.join(PACKAGE, 'node_modules', '.bin', 'prisma')

const SCHEMA = `datasource db {
  provider = "sqlite"
}

generator client {
  provider = "prisma-client"
  output   = "generated/client"
}

model User {
  id    Int     @id @default(autoincrement())
  email String  @unique
  name  String?
  role  Role    @default(VIEWER)
  posts Post[]
}

model Post {
  id        Int     @id @default(autoincrement())
  title     String
  published Boolean @default(false)
  authorId  Int
  author    User    @relation(fields: [authorId], references: [id])
}

enum Role {
  ADMIN
  VIEWER
}
`

const project: {
  dir: string
  call: (url: string, body?: unknown) => Promise<{ status: number; json: unknown }>
  reload: () => Promise<unknown>
  close: () => Promise<void>
} = {
  dir: '',
  call: () => Promise.reject(new Error('not set up')),
  reload: () => Promise.reject(new Error('not set up')),
  close: () => Promise.resolve(),
}

function link(dir: string, name: string, target: string) {
  const at = path.join(dir, 'node_modules', ...name.split('/'))
  mkdirSync(path.dirname(at), { recursive: true })
  symlinkSync(realpathSync(target), at, 'dir')
}

function generate(schemaPath: string) {
  const result = spawnSync(PRISMA, ['generate', '--schema', schemaPath], { encoding: 'utf8' })
  expect(result.status, `prisma generate\n${result.stderr}`).toBe(0)
}

/** How many rows the table has, read straight from the file rather than through Studio. */
function countOf(table: string) {
  const db = new DatabaseSync(path.join(project.dir, 'dev.db'))
  try {
    return Number(db.prepare(`SELECT count(*) AS n FROM "${table}"`).get()?.['n'])
  } finally {
    db.close()
  }
}

function labelsOf(json: unknown) {
  return typeof json === 'object' && json !== null && 'items' in json && Array.isArray(json.items)
    ? json.items.map((item: { label: string }) => item.label)
    : []
}

describe('the Prisma Client page on a generated client', () => {
  beforeAll(async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-studio-prisma-'))
    project.dir = dir
    link(dir, '@prisma/client', path.join(ROOT, 'node_modules', '@prisma', 'client'))
    link(
      dir,
      '@prisma/adapter-better-sqlite3',
      path.join(ROOT, 'node_modules', '@prisma', 'adapter-better-sqlite3'),
    )
    link(dir, 'typescript', path.join(PACKAGE, 'node_modules', 'typescript-5'))
    const schemaPath = path.join(dir, 'schema.prisma')
    writeFileSync(schemaPath, SCHEMA)
    generate(schemaPath)
    const db = new DatabaseSync(path.join(dir, 'dev.db'))
    db.exec(`
    CREATE TABLE "User" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "email" TEXT NOT NULL UNIQUE,
      "name" TEXT,
      "role" TEXT NOT NULL DEFAULT 'VIEWER'
    );
    CREATE TABLE "Post" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "title" TEXT NOT NULL,
      "published" BOOLEAN NOT NULL DEFAULT false,
      "authorId" INTEGER NOT NULL REFERENCES "User"("id")
    );
    INSERT INTO "User" ("email", "name", "role") VALUES
      ('ada@example.com', 'Ada', 'ADMIN'),
      ('bob@example.com', 'Bob', 'VIEWER'),
      ('cy@example.org', NULL, 'VIEWER');
    INSERT INTO "Post" ("title", "published", "authorId") VALUES
      ('Hello', 1, 1),
      ('Draft', 0, 1),
      ('Notes', 1, 2);
  `)
    db.close()
    const state = createStudioState({ schemaPath })
    const reload = () =>
      Effect.runPromise(Effect.provide(loadSnapshot({ state }), NodeFileSystem.layer))
    await reload()
    const client = createProjectClient({
      target: { url: 'file:./dev.db', dialect: 'sqlite' },
      reason: null,
      schemaDir: dir,
      cwd: dir,
    })
    const app = createStudioApp({
      state,
      staticDir: dir,
      db: disconnectedDatabase(),
      client,
      typescript: createTypeChecker({ schemaDir: dir, cwd: dir }),
    })
    project.reload = reload
    project.close = () => Effect.runPromise(client.close)
    project.call = async (url, body) => {
      const response = await app.request(
        url,
        body === undefined
          ? { method: 'GET' }
          : {
              method: 'POST',
              body: JSON.stringify(body),
              headers: { 'content-type': 'application/json' },
            },
      )
      const json: unknown = await response.json()
      return { status: response.status, json }
    }
  }, 120_000)

  afterAll(async () => {
    await project.close()
    rmSync(project.dir, { recursive: true, force: true })
  })

  it('loads the client from the generator output with TypeScript for the editor', async () => {
    const installed = JSON.parse(
      readFileSync(path.join(PACKAGE, 'node_modules', 'typescript-5', 'package.json'), 'utf8'),
    ) as { readonly version: string }
    expect(await project.call('/api/client')).toStrictEqual({
      status: 200,
      json: {
        available: true,
        source: 'generated/client',
        error: null,
        typescript: installed.version,
        typesError: null,
      },
    })
  })

  it('returns the rows and the statements Prisma Client sent for them, in order', async () => {
    // The users, then their posts: `include` is a second statement, and both are Prisma's own.
    // The layout follows the connected database's dialect; here Studio's own connection is off.
    expect(
      await project.call('/api/client/run', {
        query:
          'prisma.user.findMany({ where: { email: { endsWith: "example.com" } }, orderBy: { id: "asc" }, include: { posts: { where: { published: true }, select: { title: true } } } })',
      }),
    ).toStrictEqual({
      status: 200,
      json: {
        result: [
          {
            id: 1,
            email: 'ada@example.com',
            name: 'Ada',
            role: 'ADMIN',
            posts: [{ title: 'Hello' }],
          },
          {
            id: 2,
            email: 'bob@example.com',
            name: 'Bob',
            role: 'VIEWER',
            posts: [{ title: 'Notes' }],
          },
        ],
        rowCount: 2,
        truncated: false,
        queries: [
          {
            sql: "SELECT `main`.`User`.`id`, `main`.`User`.`email`, `main`.`User`.`name`, `main`.`User`.`role` FROM `main`.`User` WHERE `main`.`User`.`email` LIKE ('%' || ?) ORDER BY `main`.`User`.`id` ASC LIMIT ? OFFSET ?",
            formatted:
              "SELECT\n  `main`.`User`.`id`,\n  `main`.`User`.`email`,\n  `main`.`User`.`name`,\n  `main`.`User`.`role`\nFROM\n  `main`.`User`\nWHERE\n  `main`.`User`.`email` LIKE ('%' || ?)\nORDER BY\n  `main`.`User`.`id` ASC\nLIMIT\n  ?\nOFFSET\n  ?",
            params: ['example.com', -1, '0'],
            durationMs: expect.any(Number),
          },
          {
            sql: 'SELECT `main`.`Post`.`id`, `main`.`Post`.`title`, `main`.`Post`.`authorId` FROM `main`.`Post` WHERE (`main`.`Post`.`published` = ? AND `main`.`Post`.`authorId` IN (?,?)) LIMIT ? OFFSET ?',
            formatted:
              'SELECT\n  `main`.`Post`.`id`,\n  `main`.`Post`.`title`,\n  `main`.`Post`.`authorId`\nFROM\n  `main`.`Post`\nWHERE\n  (\n    `main`.`Post`.`published` = ?\n    AND `main`.`Post`.`authorId` IN (?, ?)\n  )\nLIMIT\n  ?\nOFFSET\n  ?',
            params: [true, 1, 2, -1, '0'],
            durationMs: expect.any(Number),
          },
        ],
        durationMs: expect.any(Number),
      },
    })
  })

  it('previews the statements a read sends as the run sends them, and changes nothing for a write', async () => {
    const query =
      'prisma.user.findMany({ where: { role: "VIEWER" }, include: { posts: { select: { title: true } } } })'
    const sqlOf = (json: unknown) =>
      listOf(json, 'queries').map((entry: { sql: string; params: unknown[] }) => [
        entry.sql,
        entry.params,
      ])
    const preview = await project.call('/api/client/preview', { query })
    const run = await project.call('/api/client/run', { query })
    expect(preview).toStrictEqual({
      status: 200,
      json: {
        queries: [
          {
            sql: 'SELECT `main`.`User`.`id`, `main`.`User`.`email`, `main`.`User`.`name`, `main`.`User`.`role` FROM `main`.`User` WHERE `main`.`User`.`role` = ? LIMIT ? OFFSET ?',
            formatted:
              'SELECT\n  `main`.`User`.`id`,\n  `main`.`User`.`email`,\n  `main`.`User`.`name`,\n  `main`.`User`.`role`\nFROM\n  `main`.`User`\nWHERE\n  `main`.`User`.`role` = ?\nLIMIT\n  ?\nOFFSET\n  ?',
            params: ['VIEWER', -1, '0'],
            durationMs: expect.any(Number),
          },
          {
            sql: 'SELECT `main`.`Post`.`id`, `main`.`Post`.`title`, `main`.`Post`.`authorId` FROM `main`.`Post` WHERE `main`.`Post`.`authorId` IN (?,?) LIMIT ? OFFSET ?',
            formatted:
              'SELECT\n  `main`.`Post`.`id`,\n  `main`.`Post`.`title`,\n  `main`.`Post`.`authorId`\nFROM\n  `main`.`Post`\nWHERE\n  `main`.`Post`.`authorId` IN (?, ?)\nLIMIT\n  ?\nOFFSET\n  ?',
            params: [2, 3, -1, '0'],
            durationMs: expect.any(Number),
          },
        ],
        durationMs: expect.any(Number),
      },
    })
    expect(sqlOf(preview.json)).toStrictEqual(sqlOf(run.json))

    const posts = async () => {
      const { json } = await project.call('/api/client/run', { query: 'prisma.post.count()' })
      return fieldOf(json, 'result')
    }
    expect(await posts()).toBe(3)
    const refused = await project.call('/api/client/preview', { query: 'prisma.post.deleteMany()' })
    expect(refused.status).toBe(422)
    expect(await posts()).toBe(3)
  })

  it('names the models a call touches through its relations, with the fields it names', async () => {
    expect(
      await project.call('/api/client/analyze', {
        query:
          'prisma.user.findMany({ where: { posts: { some: { published: true } } }, include: { posts: { select: { title: true } } } })',
      }),
    ).toStrictEqual({
      status: 200,
      json: {
        calls: [
          { model: 'User', operation: 'findMany', write: false, range: { start: 0, end: 122 } },
        ],
        transaction: false,
        touched: [
          { model: 'User', fields: ['posts'] },
          { model: 'Post', fields: ['published', 'title'] },
        ],
        diagnostics: [],
      },
    })
    expect(
      await project.call('/api/client/analyze', {
        query:
          'prisma.$transaction([prisma.post.count({ where: { author: { role: "ADMIN" } } }), prisma.user.count()])',
      }),
    ).toStrictEqual({
      status: 200,
      json: {
        calls: [
          { model: 'Post', operation: 'count', write: false, range: { start: 21, end: 80 } },
          { model: 'User', operation: 'count', write: false, range: { start: 82, end: 101 } },
        ],
        transaction: true,
        touched: [
          { model: 'Post', fields: ['author'] },
          { model: 'User', fields: ['role'] },
        ],
        diagnostics: [],
      },
    })
  })

  it('runs a batch $transaction: the write reaches the database, and its INSERT is listed', async () => {
    const before = countOf('Post')
    const { status, json } = await project.call('/api/client/run', {
      query:
        'prisma.$transaction([prisma.post.create({ data: { title: "Batch", authorId: 3 } }), prisma.post.count({ where: { authorId: 3 } })])',
    })
    expect({ status, json }).toStrictEqual({
      status: 200,
      json: {
        result: [{ id: 4, title: 'Batch', published: false, authorId: 3 }, 1],
        rowCount: 2,
        truncated: false,
        queries: [
          {
            sql: 'INSERT INTO `main`.`Post` (`title`, `published`, `authorId`) VALUES (?,?,?) RETURNING `id` AS `id`, `title` AS `title`, `published` AS `published`, `authorId` AS `authorId`',
            formatted:
              'INSERT INTO\n  `main`.`Post` (`title`, `published`, `authorId`)\nVALUES\n  (?, ?, ?) RETURNING `id` AS `id`,\n  `title` AS `title`,\n  `published` AS `published`,\n  `authorId` AS `authorId`',
            params: ['Batch', false, 3],
            durationMs: expect.any(Number),
          },
          {
            sql: 'SELECT COUNT(*) AS `_count$_all` FROM (SELECT `main`.`Post`.`id` FROM `main`.`Post` WHERE `main`.`Post`.`authorId` = ? LIMIT ? OFFSET ?) AS `sub`',
            formatted:
              'SELECT\n  COUNT(*) AS `_count$_all`\nFROM\n  (\n    SELECT\n      `main`.`Post`.`id`\n    FROM\n      `main`.`Post`\n    WHERE\n      `main`.`Post`.`authorId` = ?\n    LIMIT\n      ?\n    OFFSET\n      ?\n  ) AS `sub`',
            params: [3, -1, '0'],
            durationMs: expect.any(Number),
          },
          { sql: 'COMMIT', formatted: 'COMMIT', params: [], durationMs: expect.any(Number) },
        ],
        durationMs: expect.any(Number),
      },
    })
    expect(countOf('Post')).toBe(before + 1)
  })

  it('reports what Prisma Client refuses, in its own words, and changes nothing', async () => {
    const unknown = await project.call('/api/client/run', {
      query: 'prisma.user.findMany({ where: { nope: 1 } })',
    })
    expect(unknown).toStrictEqual({
      status: 422,
      json: {
        type: '/problems/validation-failed',
        title: 'Validation Failed',
        status: 422,
        detail:
          'Invalid `prisma.user.findMany()` invocation:\n\n{\n  where: {\n    nope: 1,\n    ~~~~\n?   AND?: UserWhereInput | UserWhereInput[],\n?   OR?: UserWhereInput[],\n?   NOT?: UserWhereInput | UserWhereInput[],\n?   id?: IntFilter | Int,\n?   email?: StringFilter | String,\n?   name?: StringNullableFilter | String | Null,\n?   role?: EnumRoleFilter | Role,\n?   posts?: PostListRelationFilter\n  }\n}\n\nUnknown argument `nope`. Did you mean `name`? Available options are marked with ?.',
        instance: '/api/client/run',
        errors: [
          {
            field: 'query',
            message:
              'Invalid `prisma.user.findMany()` invocation:\n\n{\n  where: {\n    nope: 1,\n    ~~~~\n?   AND?: UserWhereInput | UserWhereInput[],\n?   OR?: UserWhereInput[],\n?   NOT?: UserWhereInput | UserWhereInput[],\n?   id?: IntFilter | Int,\n?   email?: StringFilter | String,\n?   name?: StringNullableFilter | String | Null,\n?   role?: EnumRoleFilter | Role,\n?   posts?: PostListRelationFilter\n  }\n}\n\nUnknown argument `nope`. Did you mean `name`? Available options are marked with ?.',
          },
        ],
      },
    })
    const duplicate = await project.call('/api/client/run', {
      query: 'prisma.user.create({ data: { email: "ada@example.com" } })',
    })
    expect(duplicate).toStrictEqual({
      status: 422,
      json: {
        type: '/problems/validation-failed',
        title: 'Validation Failed',
        status: 422,
        detail:
          'Invalid `prisma.user.create()` invocation:\n\n\nUnique constraint failed on the fields: (`email`)',
        instance: '/api/client/run',
        errors: [
          {
            field: 'query',
            message:
              'Invalid `prisma.user.create()` invocation:\n\n\nUnique constraint failed on the fields: (`email`)',
          },
        ],
      },
    })
    expect(countOf('User')).toBe(3)
  })

  it('completes, explains and checks the query against the types prisma generate wrote', async () => {
    const where = await project.call('/api/client/complete', {
      query: 'prisma.user.findMany({ where: { ',
      offset: 33,
    })
    expect(where).toStrictEqual({
      status: 200,
      json: {
        items: [
          { label: 'AND', kind: 'property', sortText: '12', insertText: null },
          { label: 'email', kind: 'property', sortText: '12', insertText: null },
          { label: 'id', kind: 'property', sortText: '12', insertText: null },
          { label: 'name', kind: 'property', sortText: '12', insertText: null },
          { label: 'NOT', kind: 'property', sortText: '12', insertText: null },
          { label: 'OR', kind: 'property', sortText: '12', insertText: null },
          { label: 'posts', kind: 'property', sortText: '12', insertText: null },
          { label: 'role', kind: 'property', sortText: '12', insertText: null },
        ],
      },
    })
    const related = await project.call('/api/client/complete', {
      query: 'prisma.user.findMany({ where: { posts: { some: { ',
      offset: 51,
    })
    expect(related).toStrictEqual({
      status: 200,
      json: {
        items: [
          { label: 'AND', kind: 'property', sortText: '12', insertText: null },
          { label: 'author', kind: 'property', sortText: '12', insertText: null },
          { label: 'authorId', kind: 'property', sortText: '12', insertText: null },
          { label: 'id', kind: 'property', sortText: '12', insertText: null },
          { label: 'NOT', kind: 'property', sortText: '12', insertText: null },
          { label: 'OR', kind: 'property', sortText: '12', insertText: null },
          { label: 'published', kind: 'property', sortText: '12', insertText: null },
          { label: 'title', kind: 'property', sortText: '12', insertText: null },
        ],
      },
    })
    expect(
      await project.call('/api/client/complete/detail', {
        query: 'prisma.user.findMany({ where: { ',
        offset: 33,
        name: 'posts',
      }),
    ).toStrictEqual({
      status: 200,
      json: {
        detail: '(property) posts?: PostListRelationFilter | undefined',
        documentation: null,
      },
    })
    const hover = await project.call('/api/client/hover', {
      query: 'prisma.user.findMany({ take: 1 })',
      offset: 14,
    })
    expect(hover).toStrictEqual({
      status: 200,
      json: {
        contents:
          '```typescript\n(method) UserDelegate<DefaultArgs, { omit: GlobalOmitConfig | undefined; }>.findMany<{\n    take: 1;\n}>(args?: {\n    take: 1;\n} | undefined): PrismaPromise<{\n    id: number;\n    email: string;\n    name: string | null;\n    role: Role;\n}[]>\n```\n\nFind zero or more Users that matches the filter.\nNote, that providing `undefined` is treated as the value not being there.\nRead more here: https://pris.ly/d/null-undefined',
        range: { start: 12, end: 20 },
      },
    })
    expect(
      await project.call('/api/client/check', {
        query: 'prisma.user.findMany({ where: { nope: 1 }, take: 10n })',
      }),
    ).toStrictEqual({
      status: 200,
      json: {
        diagnostics: [
          {
            message:
              "Object literal may only specify known properties, and 'nope' does not exist in type 'UserWhereInput'.",
            severity: 'error',
            range: { start: 32, end: 36 },
          },
          {
            message: "Type 'bigint' is not assignable to type 'number'.",
            severity: 'error',
            range: { start: 43, end: 47 },
          },
        ],
      },
    })
    expect(
      await project.call('/api/client/check', {
        query: 'await prisma.post.create({ data: { title: "x", authorId: 1 } })',
      }),
    ).toStrictEqual({ status: 200, json: { diagnostics: [] } })
    const signature = await project.call('/api/client/signature', {
      query: 'prisma.post.create(',
      offset: 19,
    })
    expect(signature).toStrictEqual({
      status: 200,
      json: {
        signatures: [
          {
            label:
              'create(args: { select?: PostSelect<DefaultArgs> | null | undefined; omit?: PostOmit<DefaultArgs> | null | undefined; include?: PostInclude<DefaultArgs> | null | undefined; data: XOR<PostCreateInput, PostUncheckedCreateInput>; }): Prisma__PostClient<{ id: number; title: string; published: boolean; authorId: number; }, never, DefaultArgs, { omit: GlobalOmitConfig | undefined; }>',
            documentation: 'Create a Post.',
            parameters: [
              {
                label:
                  'args: { select?: PostSelect<DefaultArgs> | null | undefined; omit?: PostOmit<DefaultArgs> | null | undefined; include?: PostInclude<DefaultArgs> | null | undefined; data: XOR<PostCreateInput, PostUncheckedCreateInput>; }',
                documentation: '- Arguments to create a Post.',
              },
            ],
          },
        ],
        activeSignature: 0,
        activeParameter: 0,
      },
    })
  })

  it('completes against what prisma generate writes next, without a restart', async () => {
    const schemaPath = path.join(project.dir, 'schema.prisma')
    writeFileSync(
      schemaPath,
      SCHEMA.replace('  name  String?', '  name  String?\n  nickname String?'),
    )
    generate(schemaPath)
    await project.reload()
    const where = await project.call('/api/client/complete', {
      query: 'prisma.user.findMany({ where: { ',
      offset: 33,
    })
    expect(labelsOf(where.json)).toStrictEqual([
      'AND',
      'email',
      'id',
      'name',
      'nickname',
      'NOT',
      'OR',
      'posts',
      'role',
    ])
  })
})
