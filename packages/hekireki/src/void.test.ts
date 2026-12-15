import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { voidSchema } from './void.js'

const dirs: string[] = []

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-void-'))
  dirs.push(dir)
  return dir
}

const DATASOURCE = `datasource db {
  provider = "sqlite"
}
`

const USER = `model User {
  id String @id

  @@map("user")
}
`

const USER_WITH_POSTS = `model User {
  id    String @id
  posts Post[]

  @@map("user")
}
`

const POST = `model Post {
  id       String @id
  authorId String @map("author_id")
  author   User   @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@index([authorId])
  @@map("app_post")
}
`

const EXTERNAL = { module: '@auth-schema', tables: { user: 'userTable' } }

const POST_TABLE = `export const appPost = sqliteTable(
  'app_post',
  { id: text('id').notNull(), authorId: text('author_id').notNull() },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index('app_post_author_id_idx').on(table.authorId),
    foreignKey({
      name: 'app_post_author_id_fkey',
      columns: [table.authorId],
      foreignColumns: [userTable.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)
`

describe('voidSchema', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes the schema of a Prisma schema given as text, formatted', async () => {
    await expect(voidSchema({ schema: `${DATASOURCE}\n${USER}` })).resolves
      .toBe(`import { primaryKey, sqliteTable, text } from 'void/schema-d1'

export const user = sqliteTable('user', { id: text('id').notNull() }, (table) => [
  primaryKey({ columns: [table.id] }),
])
`)
  })

  it('reads the schema from a file, and leaves out the tables another module declares', async () => {
    const file = path.join(tmp(), 'schema.prisma')
    writeFileSync(file, `${DATASOURCE}\n${USER_WITH_POSTS}\n${POST}`)
    await expect(voidSchema({ schema: file, external: EXTERNAL })).resolves
      .toBe(`import { foreignKey, index, primaryKey, sqliteTable, text } from 'void/schema-d1'
import { userTable } from '@auth-schema'

${POST_TABLE}`)
  })

  it('reads every .prisma file of a schema directory, and writes the relations asked for', async () => {
    const dir = tmp()
    mkdirSync(path.join(dir, 'models'))
    writeFileSync(path.join(dir, 'schema.prisma'), DATASOURCE)
    writeFileSync(path.join(dir, 'models', 'user.prisma'), USER_WITH_POSTS)
    writeFileSync(path.join(dir, 'models', 'post.prisma'), POST)
    await expect(voidSchema({ schema: dir, relation: true, external: EXTERNAL })).resolves
      .toBe(`import { foreignKey, index, primaryKey, sqliteTable, text } from 'void/schema-d1'
import { userTable } from '@auth-schema'
import { relations } from 'drizzle-orm'

${POST_TABLE}
export const appPostRelations = relations(appPost, ({ one }) => ({
  author: one(userTable, { fields: [appPost.authorId], references: [userTable.id] }),
}))
`)
  })

  it('writes for SQLite, the D1 Void makes by default, where the schema names no datasource', async () => {
    await expect(voidSchema({ schema: 'model Flag {\n  id Int @id\n}\n' })).resolves
      .toBe(`import { integer, sqliteTable } from 'void/schema-d1'

export const flag = sqliteTable('Flag', { id: integer('id').primaryKey() })
`)
  })

  it('rejects with the path of a schema that is not there', async () => {
    const file = path.join(tmp(), 'schema.prisma')
    await expect(voidSchema({ schema: file })).rejects.toThrow(
      new Error(`Schema not found: ${file}`),
    )
  })

  it('rejects with what Prisma says of a schema it refuses', async () => {
    await expect(
      voidSchema({ schema: `${DATASOURCE}\nmodel Post {\n  id Int\n}\n` }),
    ).rejects.toThrow(/Each model must have at least one unique criteria/u)
  })

  it('rejects a provider Void has no database for', async () => {
    await expect(
      voidSchema({ schema: `datasource db {\n  provider = "sqlserver"\n}\n\n${USER}` }),
    ).rejects.toThrow(
      new Error(
        'Unsupported provider for Hekireki-Void: sqlserver. Supported providers are sqlite (D1), postgresql, cockroachdb, and mysql.',
      ),
    )
  })

  it('rejects an export that cannot be imported', async () => {
    await expect(
      voidSchema({
        schema: `${DATASOURCE}\n${USER}`,
        external: { module: '@auth-schema', tables: { user: 'user-table' } },
      }),
    ).rejects.toThrow(
      new Error(
        'Hekireki-Void: the export of the external table user is not an identifier: user-table.',
      ),
    )
  })
})
