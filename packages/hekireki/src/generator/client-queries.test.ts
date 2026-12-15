import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { prismaBlocks, viewNames } from '../prisma/schema-text.js'
import {
  drizzleQueries,
  drizzleSqlModule,
  kyselyQueries,
  kyselySqlModule,
  voidQueries,
} from './client-queries.js'
import { drizzleSchema } from './drizzle.js'

const MODELS = `generator client {
  provider        = "prisma-client"
  previewFeatures = ["views"]
}

enum Role {
  ADMIN  @map("admin")
  MEMBER @map("member")
}

model User {
  id        String   @id @default(uuid(7))
  email     String   @unique
  role      Role     @default(MEMBER)
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")
  posts     Post[]

  @@map("users")
}

model Post {
  id       Int    @id @default(autoincrement())
  title    String
  authorId String @map("author_id")
  author   User   @relation(fields: [authorId], references: [id])
}

model Stock {
  country String
  code    String
  amount  BigInt

  @@id([country, code])
}

model Log {
  day  String
  line String @map("log-line")

  @@unique([day, line])
}

view Report {
  id    Int @unique
  total Int
}
`

/** The models on a provider, read from schema text as `prisma generate` reads it. */
function schemaOf(provider: 'postgresql' | 'mysql' | 'sqlite') {
  const text = `datasource db {\n  provider = "${provider}"\n}\n\n${MODELS}`
  const result = getDMMF({ datamodel: [['schema.prisma', text]] })
  if ('type' in result) throw new Error(result.error.message)
  const blocks = prismaBlocks(text)
  return { datamodel: result.datamodel, blocks, views: viewNames(blocks) }
}

function calls(
  queries: readonly { readonly model: string; readonly name: string; readonly code: string }[],
) {
  return queries.map((query) => [query.model, query.name, query.code])
}

describe('drizzleQueries', () => {
  // A model with no key but a unique pair (Log) is found by the pair; a view (Report) is read
  // and not written; a default drizzle computes (uuid, now, @updatedAt) is left out of an insert.
  it("writes each model's queries over the exports and keys of hekireki-drizzle", () => {
    const { datamodel, views } = schemaOf('postgresql')
    expect(calls(drizzleQueries(datamodel, 'postgresql', views))).toStrictEqual([
      ['User', 'select', 'await db.select().from(users)'],
      ['User', 'count', 'await db.select({ count: count() }).from(users)'],
      ['User', 'findMany', 'await db.query.users.findMany({ with: { posts: true } })'],
      ['User', 'findFirst', "await db.query.users.findFirst({ where: { id: 'example' } })"],
      ['User', 'insert', "await db.insert(users).values({ email: 'example' })"],
      [
        'User',
        'update',
        "await db.update(users).set({ email: 'example' }).where(eq(users.id, 'example'))",
      ],
      ['User', 'delete', "await db.delete(users).where(eq(users.id, 'example'))"],
      ['Post', 'select', 'await db.select().from(post)'],
      ['Post', 'count', 'await db.select({ count: count() }).from(post)'],
      ['Post', 'findMany', 'await db.query.post.findMany({ with: { author: true } })'],
      ['Post', 'findFirst', 'await db.query.post.findFirst({ where: { id: 1 } })'],
      ['Post', 'insert', "await db.insert(post).values({ title: 'example', authorId: 'example' })"],
      ['Post', 'update', "await db.update(post).set({ title: 'example' }).where(eq(post.id, 1))"],
      ['Post', 'delete', 'await db.delete(post).where(eq(post.id, 1))'],
      ['Stock', 'select', 'await db.select().from(stock)'],
      ['Stock', 'count', 'await db.select({ count: count() }).from(stock)'],
      [
        'Stock',
        'findFirst',
        "await db.query.stock.findFirst({ where: { country: 'example', code: 'example' } })",
      ],
      [
        'Stock',
        'insert',
        "await db.insert(stock).values({ country: 'example', code: 'example', amount: 1n })",
      ],
      [
        'Stock',
        'update',
        "await db.update(stock).set({ amount: 1n }).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
      ],
      [
        'Stock',
        'delete',
        "await db.delete(stock).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
      ],
      ['Log', 'select', 'await db.select().from(log)'],
      ['Log', 'count', 'await db.select({ count: count() }).from(log)'],
      [
        'Log',
        'findFirst',
        "await db.query.log.findFirst({ where: { day: 'example', line: 'example' } })",
      ],
      ['Log', 'insert', "await db.insert(log).values({ day: 'example', line: 'example' })"],
      [
        'Log',
        'delete',
        "await db.delete(log).where(and(eq(log.day, 'example'), eq(log.line, 'example')))",
      ],
      ['Report', 'select', 'await db.select().from(report)'],
      ['Report', 'count', 'await db.select({ count: count() }).from(report)'],
    ])
  })

  it('writes each call as the expression that returns its statement', () => {
    const { datamodel, views } = schemaOf('postgresql')
    expect(
      drizzleQueries(datamodel, 'postgresql', views)
        .filter((query) => query.model === 'Post')
        .map((query) => query.build),
    ).toStrictEqual([
      'db.select().from(post).toSQL()',
      'db.select({ count: count() }).from(post).toSQL()',
      'db.query.post.findMany({ with: { author: true } }).toSQL()',
      'db.query.post.findFirst({ where: { id: 1 } }).toSQL()',
      "db.insert(post).values({ title: 'example', authorId: 'example' }).toSQL()",
      "db.update(post).set({ title: 'example' }).where(eq(post.id, 1)).toSQL()",
      'db.delete(post).where(eq(post.id, 1)).toSQL()',
    ])
  })
})

const VOID_MODELS = `datasource db {
  provider = "sqlite"
}

model User {
  id    String @id
  posts Post[]

  @@map("user")
}

model Post {
  id       String @id
  title    String
  authorId String @map("author_id")
  author   User   @relation(fields: [authorId], references: [id])
  tags     Tag[]

  @@map("app_post")
}

model Tag {
  id    String @id
  posts Post[]

  @@map("one")
}
`

function voidSchemaOf() {
  const result = getDMMF({ datamodel: [['schema.prisma', VOID_MODELS]] })
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

const AUTH = { module: '@auth-schema', tables: { user: 'userTable' } }

describe('voidQueries', () => {
  // The relational queries are drizzle-orm 0.45's: a row is found by `eq`, not by an object.
  it("writes each model's queries over the exports of hekireki-void", () => {
    expect(calls(voidQueries(voidSchemaOf(), 'sqlite', new Set(), true))).toStrictEqual([
      ['User', 'select', 'await db.select().from(user)'],
      ['User', 'count', 'await db.select({ count: count() }).from(user)'],
      ['User', 'findMany', 'await db.query.user.findMany({ with: { posts: true } })'],
      ['User', 'findFirst', "await db.query.user.findFirst({ where: eq(user.id, 'example') })"],
      ['User', 'insert', "await db.insert(user).values({ id: 'example' })"],
      ['User', 'delete', "await db.delete(user).where(eq(user.id, 'example'))"],
      ['Post', 'select', 'await db.select().from(appPost)'],
      ['Post', 'count', 'await db.select({ count: count() }).from(appPost)'],
      [
        'Post',
        'findMany',
        'await db.query.appPost.findMany({ with: { author: true, tags: true } })',
      ],
      [
        'Post',
        'findFirst',
        "await db.query.appPost.findFirst({ where: eq(appPost.id, 'example') })",
      ],
      [
        'Post',
        'insert',
        "await db.insert(appPost).values({ id: 'example', title: 'example', authorId: 'example' })",
      ],
      [
        'Post',
        'update',
        "await db.update(appPost).set({ title: 'example' }).where(eq(appPost.id, 'example'))",
      ],
      ['Post', 'delete', "await db.delete(appPost).where(eq(appPost.id, 'example'))"],
      ['Tag', 'select', 'await db.select().from(oneTable)'],
      ['Tag', 'count', 'await db.select({ count: count() }).from(oneTable)'],
      ['Tag', 'findMany', 'await db.query.oneTable.findMany({ with: { posts: true } })'],
      [
        'Tag',
        'findFirst',
        "await db.query.oneTable.findFirst({ where: eq(oneTable.id, 'example') })",
      ],
      ['Tag', 'insert', "await db.insert(oneTable).values({ id: 'example' })"],
      ['Tag', 'delete', "await db.delete(oneTable).where(eq(oneTable.id, 'example'))"],
    ])
  })

  // `db/schema.ts` imports the table and writes no `relations` for it, so nothing reads it
  // through `db.query`; the list of its rows on another table is not written either.
  it('names a table another module declares by its export, and leaves out its relational queries', () => {
    expect(
      calls(voidQueries(voidSchemaOf(), 'sqlite', new Set(), true, AUTH)).filter(
        ([model]) => model === 'User',
      ),
    ).toStrictEqual([
      ['User', 'select', 'await db.select().from(userTable)'],
      ['User', 'count', 'await db.select({ count: count() }).from(userTable)'],
      ['User', 'insert', "await db.insert(userTable).values({ id: 'example' })"],
      ['User', 'delete', "await db.delete(userTable).where(eq(userTable.id, 'example'))"],
    ])
  })

  it('reads no relations where the schema holds none', () => {
    expect(
      voidQueries(voidSchemaOf(), 'sqlite', new Set(), false, AUTH).map((query) => query.name),
    ).toStrictEqual(
      [
        ['select', 'count', 'insert', 'delete'],
        ['select', 'count', 'findFirst', 'insert', 'update', 'delete'],
        ['select', 'count', 'findFirst', 'insert', 'delete'],
      ].flat(),
    )
  })

  // The SQL is built over the tables of hekireki-drizzle, whose exports are not always Void's
  // (`one` is a name of a `relations` callback there); a relational query has none to build.
  it('builds each call over the exports of hekireki-drizzle, and no relational query', () => {
    expect(
      voidQueries(voidSchemaOf(), 'sqlite', new Set(), true, AUTH)
        .filter((query) => query.model !== 'Post')
        .map((query) => query.build),
    ).toStrictEqual([
      'db.select().from(user).toSQL()',
      'db.select({ count: count() }).from(user).toSQL()',
      "db.insert(user).values({ id: 'example' }).toSQL()",
      "db.delete(user).where(eq(user.id, 'example')).toSQL()",
      'db.select().from(one).toSQL()',
      'db.select({ count: count() }).from(one).toSQL()',
      null,
      null,
      "db.insert(one).values({ id: 'example' }).toSQL()",
      "db.delete(one).where(eq(one.id, 'example')).toSQL()",
    ])
  })
})

describe('kyselyQueries', () => {
  // Kysely fills nothing, so an insert gives the id and @updatedAt as well; a column is named as
  // the database names it, and one that is no identifier is a quoted key.
  it("writes each model's queries over the DB of hekireki-kysely, with no query of relations", () => {
    const { datamodel, views } = schemaOf('postgresql')
    expect(calls(kyselyQueries(datamodel, 'postgresql', views))).toStrictEqual([
      ['User', 'selectFrom', "await db.selectFrom('users').selectAll().execute()"],
      [
        'User',
        'count',
        "await db.selectFrom('users').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
      ],
      [
        'User',
        'selectFrom',
        "await db.selectFrom('users').selectAll().where('id', '=', 'example').executeTakeFirst()",
      ],
      [
        'User',
        'insertInto',
        "await db.insertInto('users').values({ id: 'example', email: 'example', updated_at: new Date('2026-01-01T00:00:00.000Z') }).execute()",
      ],
      [
        'User',
        'updateTable',
        "await db.updateTable('users').set({ email: 'example' }).where('id', '=', 'example').execute()",
      ],
      ['User', 'deleteFrom', "await db.deleteFrom('users').where('id', '=', 'example').execute()"],
      ['Post', 'selectFrom', "await db.selectFrom('Post').selectAll().execute()"],
      [
        'Post',
        'count',
        "await db.selectFrom('Post').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
      ],
      [
        'Post',
        'selectFrom',
        "await db.selectFrom('Post').selectAll().where('id', '=', 1).executeTakeFirst()",
      ],
      [
        'Post',
        'insertInto',
        "await db.insertInto('Post').values({ title: 'example', author_id: 'example' }).execute()",
      ],
      [
        'Post',
        'updateTable',
        "await db.updateTable('Post').set({ title: 'example' }).where('id', '=', 1).execute()",
      ],
      ['Post', 'deleteFrom', "await db.deleteFrom('Post').where('id', '=', 1).execute()"],
      ['Stock', 'selectFrom', "await db.selectFrom('Stock').selectAll().execute()"],
      [
        'Stock',
        'count',
        "await db.selectFrom('Stock').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
      ],
      [
        'Stock',
        'selectFrom',
        "await db.selectFrom('Stock').selectAll().where('country', '=', 'example').where('code', '=', 'example').executeTakeFirst()",
      ],
      [
        'Stock',
        'insertInto',
        "await db.insertInto('Stock').values({ country: 'example', code: 'example', amount: 1n }).execute()",
      ],
      [
        'Stock',
        'updateTable',
        "await db.updateTable('Stock').set({ amount: 1n }).where('country', '=', 'example').where('code', '=', 'example').execute()",
      ],
      [
        'Stock',
        'deleteFrom',
        "await db.deleteFrom('Stock').where('country', '=', 'example').where('code', '=', 'example').execute()",
      ],
      ['Log', 'selectFrom', "await db.selectFrom('Log').selectAll().execute()"],
      [
        'Log',
        'count',
        "await db.selectFrom('Log').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
      ],
      [
        'Log',
        'selectFrom',
        "await db.selectFrom('Log').selectAll().where('day', '=', 'example').where('log-line', '=', 'example').executeTakeFirst()",
      ],
      [
        'Log',
        'insertInto',
        "await db.insertInto('Log').values({ day: 'example', 'log-line': 'example' }).execute()",
      ],
      [
        'Log',
        'deleteFrom',
        "await db.deleteFrom('Log').where('day', '=', 'example').where('log-line', '=', 'example').execute()",
      ],
      ['Report', 'selectFrom', "await db.selectFrom('Report').selectAll().execute()"],
      [
        'Report',
        'count',
        "await db.selectFrom('Report').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
      ],
    ])
  })

  it('writes each call as the expression that returns its statement', () => {
    const { datamodel, views } = schemaOf('postgresql')
    expect(
      kyselyQueries(datamodel, 'postgresql', views)
        .filter((query) => query.model === 'Post')
        .map((query) => query.build),
    ).toStrictEqual([
      "db.selectFrom('Post').selectAll().compile()",
      "db.selectFrom('Post').select((eb) => eb.fn.countAll().as('count')).compile()",
      "db.selectFrom('Post').selectAll().where('id', '=', 1).compile()",
      "db.insertInto('Post').values({ title: 'example', author_id: 'example' }).compile()",
      "db.updateTable('Post').set({ title: 'example' }).where('id', '=', 1).compile()",
      "db.deleteFrom('Post').where('id', '=', 1).compile()",
    ])
  })

  // better-sqlite3 binds no Date, and hekireki-kysely types a DateTime there as its text.
  it('gives a SQLite DateTime as the text Prisma writes', () => {
    const { datamodel, views } = schemaOf('sqlite')
    expect(
      calls(kyselyQueries(datamodel, 'sqlite', views).filter((query) => query.model === 'User'))[3],
    ).toStrictEqual([
      'User',
      'insertInto',
      "await db.insertInto('users').values({ id: 'example', email: 'example', created_at: '2026-01-01T00:00:00.000+00:00', updated_at: '2026-01-01T00:00:00.000+00:00' }).execute()",
    ])
  })
})

describe('drizzleSqlModule', () => {
  // The module is imported from memory: plain JavaScript, every drizzle-orm module named by
  // where it is, and no id generator imported or called.
  it('writes the schema as JavaScript, its computed defaults held still, and each query over it', () => {
    const { datamodel, blocks, views } = schemaOf('sqlite')
    const schema = drizzleSchema(datamodel, 'sqlite', datamodel.indexes, views, blocks)
    const queries = drizzleQueries(datamodel, 'sqlite', views).filter((q) => q.model === 'Report')
    expect(drizzleSqlModule(schema, 'sqlite', queries, (specifier) => `file:///${specifier}.js`))
      .toBe(`import { customType, foreignKey, integer, primaryKey, sqliteTable, sqliteView, text, uniqueIndex } from "file:///drizzle-orm/sqlite-core.js"
import { defineRelations } from "file:///drizzle-orm.js"

const bigInteger = customType({
  dataType: () => 'bigint',
  toDriver: (value) => value,
  fromDriver: (value) => BigInt(value),
})

const utcDateTime = customType({
  dataType: () => 'datetime',
  toDriver: (value) => value.toISOString().replace('Z', '+00:00'),
  fromDriver: (value) => {
    if (typeof value === 'number' || /^-?\\d+$/u.test(value)) return new Date(Number(value))
    const iso = value.replace(' ', 'T').replace(/ (?=[+-]\\d\\d:?\\d\\d$)/u, '')
    return new Date(/T[\\d:.]+$/u.test(iso) ? \`\${iso}Z\` : iso)
  },
})

const utcNow = (() => {
  let now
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

export const users = sqliteTable('users', { id: text('id').notNull().$defaultFn(() => '<uuid(7)>'), email: text('email').notNull(), role: text('role', { enum: ['admin', 'member'] }).notNull().default('member'), createdAt: utcDateTime('created_at').notNull().$defaultFn(() => new Date('2026-01-01T00:00:00.000Z')), updatedAt: utcDateTime('updated_at').notNull().$onUpdate(() => new Date('2026-01-01T00:00:00.000Z')) }, (table) => [primaryKey({ columns: [table.id] }), uniqueIndex('users_email_key').on(table.email)])

export const post = sqliteTable('Post', { id: integer('id').primaryKey({ autoIncrement: true }), title: text('title').notNull(), authorId: text('author_id').notNull() }, (table) => [foreignKey({ name: 'Post_author_id_fkey', columns: [table.authorId], foreignColumns: [users.id] }).onDelete('restrict').onUpdate('cascade')])

export const stock = sqliteTable('Stock', { country: text('country').notNull(), code: text('code').notNull(), amount: bigInteger('amount').notNull() }, (table) => [primaryKey({ name: 'Stock_pkey', columns: [table.country, table.code] })])

export const log = sqliteTable('Log', { day: text('day').notNull(), line: text('log-line').notNull() }, (table) => [uniqueIndex('Log_day_log-line_key').on(table.day, table.line)])

export const report = sqliteView('Report', { id: integer('id').notNull(), total: integer('total').notNull() }).existing()

export const relations = defineRelations({ users, post, stock, log, report }, (r) => ({ users: { posts: r.many.post() }, post: { author: r.one.users({ from: r.post.authorId, to: r.users.id, optional: false }) } }))
import { drizzle as __drizzle } from "file:///drizzle-orm/sqlite-proxy.js"
import { and as __and, count as __count, eq as __eq } from "file:///drizzle-orm.js"

export default ((db, and, count, eq) => [
  () => db.select().from(report).toSQL(),
  () => db.select({ count: count() }).from(report).toSQL(),
])(
  __drizzle(() => Promise.resolve({ rows: [] }), typeof relations === 'undefined' ? {} : { relations }),
  __and,
  __count,
  __eq,
)
`)
  })
})

describe('kyselySqlModule', () => {
  it('writes a db that runs nothing, and each query over it', () => {
    const { datamodel, views } = schemaOf('mysql')
    const queries = kyselyQueries(datamodel, 'mysql', views).filter((q) => q.model === 'Report')
    expect(kyselySqlModule('mysql', queries, (specifier) => `file:///${specifier}.js`))
      .toBe(`import { DummyDriver, Kysely, MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler } from "file:///kysely.js"

const db = new Kysely({
  dialect: {
    createAdapter: () => new MysqlAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (instance) => new MysqlIntrospector(instance),
    createQueryCompiler: () => new MysqlQueryCompiler(),
  },
})

export default [
  () => db.selectFrom('Report').selectAll().compile(),
  () => db.selectFrom('Report').select((eb) => eb.fn.countAll().as('count')).compile(),
]
`)
  })
})
