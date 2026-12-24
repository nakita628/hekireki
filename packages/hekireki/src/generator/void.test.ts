import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import type { ExternalTables } from '../helper/drizzle.js'
import { prismaBlocks, viewNames } from '../utils/prisma/schema-text.js'
import { externalProblem, voidSchema } from './void.js'

/** The Void schema of the models on a provider, read from schema text as `prisma generate` reads it. */
function schemaOf(
  provider: 'postgresql' | 'mysql' | 'sqlite',
  models: string,
  relation = false,
  external?: ExternalTables,
) {
  const text = `datasource db {\n  provider = "${provider}"\n}\n\n${models}`
  const result = getDMMF({ datamodel: [['schema.prisma', text]] })
  if ('type' in result) throw new Error(result.error.message)
  const blocks = prismaBlocks(text)
  return voidSchema(
    result.datamodel,
    provider,
    result.datamodel.indexes,
    viewNames(blocks),
    blocks,
    relation,
    external,
  )
}

const BLOG = `model User {
  id    Int    @id @default(autoincrement())
  email String @unique
  posts Post[]
}

model Post {
  id       Int      @id @default(autoincrement())
  title    String
  authorId Int
  author   User     @relation(fields: [authorId], references: [id])
  created  DateTime @default(now())
}
`

const D1 = `model Blob {
  id   BigInt @id
  data Bytes
}
`

const LEDGER = `model Ledger {
  id     Int      @id
  amount Decimal  @db.Money
  ref    Int      @db.Oid
  day    DateTime @db.Date
}
`

const FLAG = `model Flag {
  id   Int     @id
  on   Boolean @db.Bit(1)
  data Bytes
}
`

const JOINED = `model Post {
  id   Int   @id
  tags Tag[]
}

model Tag {
  id    Int    @id
  posts Post[]
}

model Person {
  id        Int      @id
  followers Person[] @relation("follows")
  following Person[] @relation("follows")
}
`

const MONARCH = `model Monarch {
  id          Int      @id
  successorId Int?     @unique
  successor   Monarch? @relation("succession", fields: [successorId], references: [id])
  predecessor Monarch? @relation("succession")
  profile     Profile?
}

model Profile {
  id        Int     @id
  monarchId Int     @unique
  monarch   Monarch @relation(fields: [monarchId], references: [id])
}
`

const TAKEN = `model One {
  id   Int    @id
  many Many[]
}

model Many {
  id    Int @id
  oneId Int
  one   One @relation(fields: [oneId], references: [id])
}

model ManyTableRelations {
  id Int @id
}
`

const STATS = `generator client {
  provider        = "prisma-client"
  previewFeatures = ["views"]
}

model User {
  id    Int        @id
  stats UserStats?
}

view UserStats {
  userId Int  @unique
  posts  Int
  user   User @relation(fields: [userId], references: [id])
}
`

// A project whose auth tables Void makes: `user` and `session` are in `@auth-schema`.
const AUTH = `enum Role {
  admin
  member
}

enum Kind {
  note
  page
}

model User {
  id       String    @id
  role     Role      @default(member)
  sessions Session[]
  posts    Post[]
  teams    Team[]
  friends  User[]    @relation("friends")
  friendOf User[]    @relation("friends")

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
  kind     Kind
  authorId String @map("author_id")
  author   User   @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@index([authorId])
  @@map("app_post")
}

model Team {
  id      String @id
  ownerId String @unique
  owner   Owner?
  members User[]
}

model Owner {
  id   String @id
  team Team   @relation(fields: [id], references: [ownerId])

  @@map("owner")
}
`

const AUTH_TABLES = {
  module: '@auth-schema',
  tables: { user: 'userTable', session: 'sessionTable' },
}

const NAMED = `model User {
  id    Int    @id
  posts Post[]

  @@map("user")
}

model Post {
  id       Int  @id
  authorId Int
  author   User @relation(fields: [authorId], references: [id])

  @@map("post")
}

model PostTable {
  id Int @id
}
`

describe('voidSchema', () => {
  describe('the modules Void hands drizzle-orm out as', () => {
    it('writes SQLite tables from void/schema-d1, the D1 Void makes by default', () => {
      expect(schemaOf('sqlite', BLOG))
        .toBe(`import { customType, foreignKey, integer, sqliteTable, text, uniqueIndex } from 'void/schema-d1'

const utcDateTime = customType<{ data: Date; driverData: string | number }>({
  dataType: () => 'datetime',
  toDriver: (value) => value.toISOString().replace('Z', '+00:00'),
  fromDriver: (value) => {
    if (typeof value === 'number' || /^-?\\d+$/u.test(value)) return new Date(Number(value))
    const iso = value.replace(' ', 'T').replace(/ (?=[+-]\\d\\d:?\\d\\d$)/u, '')
    return new Date(/T[\\d:.]+$/u.test(iso) ? \`\${iso}Z\` : iso)
  },
})

const utcNow = (() => {
  let now: Date | undefined
  return () => {
    if (now === undefined) {
      now = new Date()
      queueMicrotask(() => {
        now = undefined
      })
    }
    return now
  }
})()

export const user = sqliteTable('User', { id: integer('id').primaryKey({ autoIncrement: true }), email: text('email').notNull() }, (table) => [uniqueIndex('User_email_key').on(table.email)])

export const post = sqliteTable('Post', { id: integer('id').primaryKey({ autoIncrement: true }), title: text('title').notNull(), authorId: integer('authorId').notNull(), created: utcDateTime('created').notNull().$defaultFn(utcNow) }, (table) => [foreignKey({ name: 'Post_authorId_fkey', columns: [table.authorId], foreignColumns: [user.id] }).onDelete('restrict').onUpdate('cascade')])`)
    })

    // A Void project does not depend on drizzle-orm: `sql` is the one `void/db` exports.
    it('writes PostgreSQL tables from void/schema-pg, with sql from void/db', () => {
      expect(schemaOf('postgresql', BLOG))
        .toBe(`import { foreignKey, integer, pgTable, serial, text, timestamp, uniqueIndex } from 'void/schema-pg'
import { sql } from 'void/db'

const utcNow = (() => {
  let now: Date | undefined
  return () => {
    if (now === undefined) {
      now = new Date()
      queueMicrotask(() => {
        now = undefined
      })
    }
    return now
  }
})()

export const user = pgTable('User', { id: serial('id').primaryKey(), email: text('email').notNull() }, (table) => [uniqueIndex('User_email_key').on(table.email)])

export const post = pgTable('Post', { id: serial('id').primaryKey(), title: text('title').notNull(), authorId: integer('authorId').notNull(), created: timestamp('created', { precision: 3 }).notNull().default(sql\`CURRENT_TIMESTAMP\`).$defaultFn(utcNow) }, (table) => [foreignKey({ name: 'Post_authorId_fkey', columns: [table.authorId], foreignColumns: [user.id] }).onDelete('restrict').onUpdate('cascade')])`)
    })

    it('writes MySQL tables from void/schema-mysql, with sql from void/db', () => {
      expect(schemaOf('mysql', BLOG))
        .toBe(`import { datetime, foreignKey, int, mysqlTable, uniqueIndex, varchar } from 'void/schema-mysql'
import { sql } from 'void/db'

const utcNow = (() => {
  let now: Date | undefined
  return () => {
    if (now === undefined) {
      now = new Date()
      queueMicrotask(() => {
        now = undefined
      })
    }
    return now
  }
})()

export const user = mysqlTable('User', { id: int('id').primaryKey().autoincrement(), email: varchar('email', { length: 191 }).notNull() }, (table) => [uniqueIndex('User_email_key').on(table.email)])

export const post = mysqlTable('Post', { id: int('id').primaryKey().autoincrement(), title: varchar('title', { length: 191 }).notNull(), authorId: int('authorId').notNull(), created: datetime('created', { fsp: 3 }).notNull().default(sql\`CURRENT_TIMESTAMP(3)\`).$defaultFn(utcNow) }, (table) => [foreignKey({ name: 'Post_authorId_fkey', columns: [table.authorId], foreignColumns: [user.id] }).onDelete('restrict').onUpdate('cascade')])`)
    })
  })

  describe('column helpers on drizzle-orm 0.45', () => {
    // D1 binds no bigint, and gives a BLOB back as a number[]. The digits go as text, which the
    // column's INTEGER affinity stores as the integer Prisma keeps.
    it('sends a D1 bigint as its digits and reads a D1 blob from the array of its bytes', () => {
      expect(schemaOf('sqlite', D1))
        .toBe(`import { customType, primaryKey, sqliteTable } from 'void/schema-d1'

const bigInteger = customType<{ data: bigint; driverData: number | string }>({
  dataType: () => 'bigint',
  toDriver: (value) => value.toString(),
  fromDriver: (value) => BigInt(value),
})

const blobBytes = customType<{
  data: Uint8Array
  driverData: Uint8Array | ArrayBuffer | number[]
}>({
  dataType: () => 'blob',
  fromDriver: (value) => new Uint8Array(value),
})

export const blob = sqliteTable('Blob', { id: bigInteger('id').notNull(), data: blobBytes('data').notNull() }, (table) => [primaryKey({ columns: [table.id] })])`)
    })

    // customType has no `codec` and no `forJsonSelect` before drizzle-orm 1.0.
    it('declares the PostgreSQL helpers without a codec', () => {
      expect(schemaOf('postgresql', LEDGER))
        .toBe(`import { customType, integer, pgTable } from 'void/schema-pg'

const moneyDecimal = customType<{ data: string; driverData: string | number }>({
  dataType: () => 'money',
  fromDriver: (value) => {
    if (typeof value === 'number' || /^-?\\d+(\\.\\d+)?$/u.test(value)) return String(value)
    const money = /^(-?)\\$(\\d{1,3}(?:,\\d{3})*\\.\\d{2})$/u.exec(value)
    if (money === null) {
      throw new Error(\`money \${value} is not in the C / en_US form (lc_monetary)\`)
    }
    return \`\${money[1]}\${money[2]?.replaceAll(',', '') ?? ''}\`
  },
})

const oidInteger = customType<{ data: number; driverData: number | string }>({
  dataType: () => 'oid',
  fromDriver: (value) => Number(value),
})

const utcDate = customType<{ data: Date; driverData: string }>({
  dataType: () => 'date',
  toDriver: (value) => value.toISOString().slice(0, 10),
  fromDriver: (value) => new Date(value),
})

export const ledger = pgTable('Ledger', { id: integer('id').primaryKey(), amount: moneyDecimal('amount').notNull(), ref: oidInteger('ref').notNull(), day: utcDate('day').notNull() })`)
    })

    it('declares the MySQL helpers without a JSON form', () => {
      expect(schemaOf('mysql', FLAG))
        .toBe(`import { customType, int, mysqlTable } from 'void/schema-mysql'

const bytes = customType<{ data: Uint8Array; config: { type: string } }>({
  dataType: (config) => config?.type ?? 'longblob',
})

const bitBoolean = customType<{
  data: boolean
  driverData: Uint8Array | number | bigint | string
}>({
  dataType: () => 'bit(1)',
  fromDriver: (value) => {
    if (typeof value === 'number' || typeof value === 'bigint') return value !== 0 && value !== 0n
    if (typeof value === 'string') return [...value].some((char) => char.charCodeAt(0) !== 0)
    return value.some((byte) => byte !== 0)
  },
})

export const flag = mysqlTable('Flag', { id: int('id').primaryKey(), on: bitBoolean('on').notNull(), data: bytes('data', { type: 'longblob' }).notNull() })`)
    })
  })

  describe('relations', () => {
    it('writes none unless asked to, so the schema imports nothing Void does not hand out', () => {
      expect(schemaOf('sqlite', JOINED))
        .toBe(`import { foreignKey, index, integer, sqliteTable, uniqueIndex } from 'void/schema-d1'

export const post = sqliteTable('Post', { id: integer('id').primaryKey() })

export const tag = sqliteTable('Tag', { id: integer('id').primaryKey() })

export const person = sqliteTable('Person', { id: integer('id').primaryKey() })

export const postToTag = sqliteTable('_PostToTag', { A: integer('A').notNull(), B: integer('B').notNull() }, (table) => [uniqueIndex('_PostToTag_AB_unique').on(table.A, table.B), index('_PostToTag_B_index').on(table.B), foreignKey({ name: '_PostToTag_A_fkey', columns: [table.A], foreignColumns: [post.id] }).onDelete('cascade').onUpdate('cascade'), foreignKey({ name: '_PostToTag_B_fkey', columns: [table.B], foreignColumns: [tag.id] }).onDelete('cascade').onUpdate('cascade')])

export const follows = sqliteTable('_follows', { A: integer('A').notNull(), B: integer('B').notNull() }, (table) => [uniqueIndex('_follows_AB_unique').on(table.A, table.B), index('_follows_B_index').on(table.B), foreignKey({ name: '_follows_A_fkey', columns: [table.A], foreignColumns: [person.id] }).onDelete('cascade').onUpdate('cascade'), foreignKey({ name: '_follows_B_fkey', columns: [table.B], foreignColumns: [person.id] }).onDelete('cascade').onUpdate('cascade')])`)
    })

    it('writes one `relations` per table, from drizzle-orm itself', () => {
      expect(schemaOf('sqlite', BLOG, true))
        .toBe(`import { customType, foreignKey, integer, sqliteTable, text, uniqueIndex } from 'void/schema-d1'
import { relations } from 'drizzle-orm'

const utcDateTime = customType<{ data: Date; driverData: string | number }>({
  dataType: () => 'datetime',
  toDriver: (value) => value.toISOString().replace('Z', '+00:00'),
  fromDriver: (value) => {
    if (typeof value === 'number' || /^-?\\d+$/u.test(value)) return new Date(Number(value))
    const iso = value.replace(' ', 'T').replace(/ (?=[+-]\\d\\d:?\\d\\d$)/u, '')
    return new Date(/T[\\d:.]+$/u.test(iso) ? \`\${iso}Z\` : iso)
  },
})

const utcNow = (() => {
  let now: Date | undefined
  return () => {
    if (now === undefined) {
      now = new Date()
      queueMicrotask(() => {
        now = undefined
      })
    }
    return now
  }
})()

export const user = sqliteTable('User', { id: integer('id').primaryKey({ autoIncrement: true }), email: text('email').notNull() }, (table) => [uniqueIndex('User_email_key').on(table.email)])

export const post = sqliteTable('Post', { id: integer('id').primaryKey({ autoIncrement: true }), title: text('title').notNull(), authorId: integer('authorId').notNull(), created: utcDateTime('created').notNull().$defaultFn(utcNow) }, (table) => [foreignKey({ name: 'Post_authorId_fkey', columns: [table.authorId], foreignColumns: [user.id] }).onDelete('restrict').onUpdate('cascade')])

export const userRelations = relations(user, ({ many }) => ({ posts: many(post) }))

export const postRelations = relations(post, ({ one }) => ({ author: one(user, { fields: [post.authorId], references: [user.id] }) }))`)
    })

    // drizzle-orm 0.45 has no `through`.
    it('reads an implicit many-to-many as the rows of its join table, paired by a name per column', () => {
      expect(schemaOf('sqlite', JOINED, true))
        .toBe(`import { foreignKey, index, integer, sqliteTable, uniqueIndex } from 'void/schema-d1'
import { relations } from 'drizzle-orm'

export const post = sqliteTable('Post', { id: integer('id').primaryKey() })

export const tag = sqliteTable('Tag', { id: integer('id').primaryKey() })

export const person = sqliteTable('Person', { id: integer('id').primaryKey() })

export const postToTag = sqliteTable('_PostToTag', { A: integer('A').notNull(), B: integer('B').notNull() }, (table) => [uniqueIndex('_PostToTag_AB_unique').on(table.A, table.B), index('_PostToTag_B_index').on(table.B), foreignKey({ name: '_PostToTag_A_fkey', columns: [table.A], foreignColumns: [post.id] }).onDelete('cascade').onUpdate('cascade'), foreignKey({ name: '_PostToTag_B_fkey', columns: [table.B], foreignColumns: [tag.id] }).onDelete('cascade').onUpdate('cascade')])

export const follows = sqliteTable('_follows', { A: integer('A').notNull(), B: integer('B').notNull() }, (table) => [uniqueIndex('_follows_AB_unique').on(table.A, table.B), index('_follows_B_index').on(table.B), foreignKey({ name: '_follows_A_fkey', columns: [table.A], foreignColumns: [person.id] }).onDelete('cascade').onUpdate('cascade'), foreignKey({ name: '_follows_B_fkey', columns: [table.B], foreignColumns: [person.id] }).onDelete('cascade').onUpdate('cascade')])

export const postRelations = relations(post, ({ many }) => ({ tags: many(postToTag, { relationName: 'PostToTag_A' }) }))

export const tagRelations = relations(tag, ({ many }) => ({ posts: many(postToTag, { relationName: 'PostToTag_B' }) }))

export const personRelations = relations(person, ({ many }) => ({ followers: many(follows, { relationName: 'follows_A' }), following: many(follows, { relationName: 'follows_B' }) }))

export const postToTagRelations = relations(postToTag, ({ one }) => ({ post: one(post, { fields: [postToTag.A], references: [post.id], relationName: 'PostToTag_A' }), tag: one(tag, { fields: [postToTag.B], references: [tag.id], relationName: 'PostToTag_B' }) }))

export const followsRelations = relations(follows, ({ one }) => ({ person: one(person, { fields: [follows.A], references: [person.id], relationName: 'follows_A' }), person_: one(person, { fields: [follows.B], references: [person.id], relationName: 'follows_B' }) }))`)
    })

    // `one` takes a `relationName` only beside `fields` and `references`.
    it('names the columns of both ends of a named one-to-one, and neither of an unnamed end without a key', () => {
      expect(schemaOf('sqlite', MONARCH, true))
        .toBe(`import { foreignKey, integer, sqliteTable, uniqueIndex } from 'void/schema-d1'
import { relations } from 'drizzle-orm'

export const monarch = sqliteTable('Monarch', { id: integer('id').primaryKey(), successorId: integer('successorId') }, (table) => [uniqueIndex('Monarch_successorId_key').on(table.successorId), foreignKey({ name: 'Monarch_successorId_fkey', columns: [table.successorId], foreignColumns: [table.id] }).onDelete('set null').onUpdate('cascade')])

export const profile = sqliteTable('Profile', { id: integer('id').primaryKey(), monarchId: integer('monarchId').notNull() }, (table) => [uniqueIndex('Profile_monarchId_key').on(table.monarchId), foreignKey({ name: 'Profile_monarchId_fkey', columns: [table.monarchId], foreignColumns: [monarch.id] }).onDelete('restrict').onUpdate('cascade')])

export const monarchRelations = relations(monarch, ({ one }) => ({ successor: one(monarch, { fields: [monarch.successorId], references: [monarch.id], relationName: 'succession' }), predecessor: one(monarch, { fields: [monarch.id], references: [monarch.successorId], relationName: 'succession' }), profile: one(profile) }))

export const profileRelations = relations(profile, ({ one }) => ({ monarch: one(monarch, { fields: [profile.monarchId], references: [monarch.id] }) }))`)
    })

    it('keeps a table out of the way of `one` and `many`, and a relations export out of the way of a table', () => {
      expect(schemaOf('sqlite', TAKEN, true))
        .toBe(`import { foreignKey, integer, sqliteTable } from 'void/schema-d1'
import { relations } from 'drizzle-orm'

export const oneTable = sqliteTable('One', { id: integer('id').primaryKey() })

export const manyTable = sqliteTable('Many', { id: integer('id').primaryKey(), oneId: integer('oneId').notNull() }, (table) => [foreignKey({ name: 'Many_oneId_fkey', columns: [table.oneId], foreignColumns: [oneTable.id] }).onDelete('restrict').onUpdate('cascade')])

export const manyTableRelations = sqliteTable('ManyTableRelations', { id: integer('id').primaryKey() })

export const oneTableRelations = relations(oneTable, ({ many }) => ({ many: many(manyTable) }))

export const manyTableRelations2 = relations(manyTable, ({ one }) => ({ one: one(oneTable, { fields: [manyTable.oneId], references: [oneTable.id] }) }))`)
    })

    // `relations` takes a table.
    it('gives a view no relations, and no table a relation to one', () => {
      expect(schemaOf('postgresql', STATS, true))
        .toBe(`import { integer, pgTable, pgView } from 'void/schema-pg'

export const user = pgTable('User', { id: integer('id').primaryKey() })

export const userStats = pgView('UserStats', { userId: integer('userId').notNull(), posts: integer('posts').notNull() }).existing()`)
    })
  })
  describe('tables another module declares', () => {
    it('leaves out a model mapped to one and an enum only such models use, and points a foreign key at the import', () => {
      expect(schemaOf('postgresql', AUTH, false, AUTH_TABLES))
        .toBe(`import { foreignKey, index, pgEnum, pgTable, primaryKey, text, unique } from 'void/schema-pg'
import { userTable } from '@auth-schema'

export const kindEnum = pgEnum('Kind', ['note', 'page'])

export const appPost = pgTable('app_post', { id: text('id').primaryKey(), kind: kindEnum('kind').notNull(), authorId: text('author_id').notNull() }, (table) => [index('app_post_author_id_idx').on(table.authorId), foreignKey({ name: 'app_post_author_id_fkey', columns: [table.authorId], foreignColumns: [userTable.id] }).onDelete('cascade').onUpdate('cascade')])

export const team = pgTable('Team', { id: text('id').primaryKey(), ownerId: text('ownerId').notNull() }, (table) => [unique('Team_ownerId_key').on(table.ownerId)])

export const owner = pgTable('owner', { id: text('id').primaryKey() }, (table) => [foreignKey({ name: 'owner_id_fkey', columns: [table.id], foreignColumns: [team.ownerId] }).onDelete('restrict').onUpdate('cascade')])

export const teamToUser = pgTable('_TeamToUser', { A: text('A').notNull(), B: text('B').notNull() }, (table) => [primaryKey({ name: '_TeamToUser_AB_pkey', columns: [table.A, table.B] }), index('_TeamToUser_B_index').on(table.B), foreignKey({ name: '_TeamToUser_A_fkey', columns: [table.A], foreignColumns: [team.id] }).onDelete('cascade').onUpdate('cascade'), foreignKey({ name: '_TeamToUser_B_fkey', columns: [table.B], foreignColumns: [userTable.id] }).onDelete('cascade').onUpdate('cascade')])`)
    })

    // drizzle-orm 0.45 pairs a list with the `one` on the other table, which is not the schema's
    // to give relations.
    it('writes the relations of its own tables, and none that leans on an external table to name the columns', () => {
      expect(schemaOf('postgresql', AUTH, true, AUTH_TABLES))
        .toBe(`import { foreignKey, index, pgEnum, pgTable, primaryKey, text, unique } from 'void/schema-pg'
import { userTable } from '@auth-schema'
import { relations } from 'drizzle-orm'

export const kindEnum = pgEnum('Kind', ['note', 'page'])

export const appPost = pgTable('app_post', { id: text('id').primaryKey(), kind: kindEnum('kind').notNull(), authorId: text('author_id').notNull() }, (table) => [index('app_post_author_id_idx').on(table.authorId), foreignKey({ name: 'app_post_author_id_fkey', columns: [table.authorId], foreignColumns: [userTable.id] }).onDelete('cascade').onUpdate('cascade')])

export const team = pgTable('Team', { id: text('id').primaryKey(), ownerId: text('ownerId').notNull() }, (table) => [unique('Team_ownerId_key').on(table.ownerId)])

export const owner = pgTable('owner', { id: text('id').primaryKey() }, (table) => [foreignKey({ name: 'owner_id_fkey', columns: [table.id], foreignColumns: [team.ownerId] }).onDelete('restrict').onUpdate('cascade')])

export const teamToUser = pgTable('_TeamToUser', { A: text('A').notNull(), B: text('B').notNull() }, (table) => [primaryKey({ name: '_TeamToUser_AB_pkey', columns: [table.A, table.B] }), index('_TeamToUser_B_index').on(table.B), foreignKey({ name: '_TeamToUser_A_fkey', columns: [table.A], foreignColumns: [team.id] }).onDelete('cascade').onUpdate('cascade'), foreignKey({ name: '_TeamToUser_B_fkey', columns: [table.B], foreignColumns: [userTable.id] }).onDelete('cascade').onUpdate('cascade')])

export const appPostRelations = relations(appPost, ({ one }) => ({ author: one(userTable, { fields: [appPost.authorId], references: [userTable.id] }) }))

export const teamRelations = relations(team, ({ one, many }) => ({ owner: one(owner), members: many(teamToUser, { relationName: 'TeamToUser_A' }) }))

export const ownerRelations = relations(owner, ({ one }) => ({ team: one(team, { fields: [owner.id], references: [team.ownerId] }) }))

export const teamToUserRelations = relations(teamToUser, ({ one }) => ({ team: one(team, { fields: [teamToUser.A], references: [team.id], relationName: 'TeamToUser_A' }), user: one(userTable, { fields: [teamToUser.B], references: [userTable.id], relationName: 'TeamToUser_B' }) }))`)
    })

    it('lets a table of its own give way to the name of an import, used by a model or not', () => {
      expect(
        schemaOf('sqlite', NAMED, false, {
          module: '../auth',
          tables: { user: 'post', account: 'postTable' },
        }),
      ).toBe(`import { foreignKey, integer, sqliteTable } from 'void/schema-d1'
import { post } from '../auth'

export const postTable2 = sqliteTable('post', { id: integer('id').primaryKey(), authorId: integer('authorId').notNull() }, (table) => [foreignKey({ name: 'post_authorId_fkey', columns: [table.authorId], foreignColumns: [post.id] }).onDelete('restrict').onUpdate('cascade')])

export const postTableTable = sqliteTable('PostTable', { id: integer('id').primaryKey() })`)
    })

    it('imports nothing where no table of its own points at an external one', () => {
      expect(
        schemaOf('sqlite', NAMED, true, {
          module: '@auth-schema',
          tables: { user: 'userTable', post: 'postTable' },
        }),
      ).toBe(`import { integer, sqliteTable } from 'void/schema-d1'

export const postTableTable = sqliteTable('PostTable', { id: integer('id').primaryKey() })`)
    })
  })
})

describe('externalProblem', () => {
  it('finds none in a module and exports that can be imported', () => {
    expect(externalProblem(AUTH_TABLES)).toBeNull()
  })

  it('names the module that is not there', () => {
    expect(externalProblem({ module: '', tables: { user: 'userTable' } })).toBe(
      'the module of the external tables is empty',
    )
  })

  it('names the export that is not an identifier', () => {
    expect(externalProblem({ module: '@auth-schema', tables: { user: 'user-table' } })).toBe(
      'the export of the external table user is not an identifier: user-table',
    )
  })
})
