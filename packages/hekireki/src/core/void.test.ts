import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import type { GeneratorOptions } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { voidCloud } from './void.js'

const dirs: string[] = []

// The models of Better Auth as a project writes them beside its own: each mapped to the table
// Void makes, and `Post` holding a foreign key to one of them.
const SCHEMA = `datasource db {
  provider = "sqlite"
}

model User {
  id       String    @id
  email    String    @unique
  sessions Session[]
  posts    Post[]

  @@map("user")
}

model Session {
  id     String @id
  userId String @map("user_id")
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("session")
}

model Post {
  id       String @id
  authorId String @map("author_id")
  author   User   @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@map("post")
}
`

// The tables the organization plugin adds, beside a table of the project that points at one.
const ORGANIZATION = `datasource db {
  provider = "sqlite"
}

model Organization {
  id       String    @id
  projects Project[]

  @@map("organization")
}

model TeamMember {
  id String @id

  @@map("teamMember")
}

model Project {
  id             String       @id
  organizationId String
  organization   Organization @relation(fields: [organizationId], references: [id])

  @@map("project")
}
`

/** What `hekireki-void` writes for the schema with the block's `config`. */
async function generate(config: Record<string, string>, schema = SCHEMA) {
  const dmmf = getDMMF({ datamodel: [['schema.prisma', schema]] })
  if ('type' in dmmf) throw new Error(dmmf.error.message)
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-void-'))
  dirs.push(dir)
  const options = {
    generator: { isCustomOutput: true, output: { fromEnvVar: null, value: dir }, config },
    datasources: [{ activeProvider: 'sqlite' }],
    datamodel: schema,
    dmmf,
  } as unknown as GeneratorOptions
  await Effect.runPromise(Effect.provide(voidCloud(options), NodeFileSystem.layer))
  return readFileSync(path.join(dir, 'schema.ts'), 'utf8')
}

const POST = `export const post = sqliteTable(
  'post',
  { id: text('id').notNull(), authorId: text('author_id').notNull() },
  (table) => [
    primaryKey({ columns: [table.id] }),
    foreignKey({
      name: 'post_author_id_fkey',
      columns: [table.authorId],
      foreignColumns: [userTable.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)
`

describe('voidCloud', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  // No option names them: the tables of Better Auth are Void's, known by their names.
  it("imports the tables of Better Auth from Void's module, and declares the others", async () => {
    await expect(generate({})).resolves
      .toBe(`import { foreignKey, primaryKey, sqliteTable, text } from 'void/schema-d1'
import { userTable } from '@auth-schema'

${POST}`)
  })

  it('reads a relation to a table of Better Auth through the import', async () => {
    await expect(generate({ relation: 'true' })).resolves
      .toBe(`import { foreignKey, primaryKey, sqliteTable, text } from 'void/schema-d1'
import { userTable } from '@auth-schema'
import { relations } from 'drizzle-orm'

${POST}
export const postRelations = relations(post, ({ one }) => ({
  author: one(userTable, { fields: [post.authorId], references: [userTable.id] }),
}))
`)
  })

  it('imports the tables a Better Auth plugin adds as well', async () => {
    await expect(generate({}, ORGANIZATION)).resolves
      .toBe(`import { foreignKey, primaryKey, sqliteTable, text } from 'void/schema-d1'
import { organizationTable } from '@auth-schema'

export const project = sqliteTable(
  'project',
  { id: text('id').notNull(), organizationId: text('organizationId').notNull() },
  (table) => [
    primaryKey({ columns: [table.id] }),
    foreignKey({
      name: 'project_organizationId_fkey',
      columns: [table.organizationId],
      foreignColumns: [organizationTable.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
  ],
)
`)
  })

  it('declares them like any other table where `auth` is false', async () => {
    await expect(generate({ auth: 'false' })).resolves
      .toBe(`import { foreignKey, primaryKey, sqliteTable, text, uniqueIndex } from 'void/schema-d1'

export const user = sqliteTable(
  'user',
  { id: text('id').notNull(), email: text('email').notNull() },
  (table) => [primaryKey({ columns: [table.id] }), uniqueIndex('user_email_key').on(table.email)],
)

export const session = sqliteTable(
  'session',
  { id: text('id').notNull(), userId: text('user_id').notNull() },
  (table) => [
    primaryKey({ columns: [table.id] }),
    foreignKey({ name: 'session_user_id_fkey', columns: [table.userId], foreignColumns: [user.id] })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)

export const post = sqliteTable(
  'post',
  { id: text('id').notNull(), authorId: text('author_id').notNull() },
  (table) => [
    primaryKey({ columns: [table.id] }),
    foreignKey({
      name: 'post_author_id_fkey',
      columns: [table.authorId],
      foreignColumns: [user.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
)
`)
  })
})
