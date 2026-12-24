import { getDMMF } from '@prisma/get-dmmf'
import { Effect } from 'effect'
import { describe, expect, it } from 'vite-plus/test'

import {
  drizzleQueries,
  drizzleSqlModule,
  kyselyQueries,
  kyselySqlModule,
} from '../generator/client-queries.js'
import { drizzleSchema } from '../generator/drizzle.js'
import { prismaBlocks, viewNames } from '../utils/prisma/schema-text.js'
import type { BuiltQuery } from './client-sql.js'
import { clientSql } from './client-sql.js'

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

function rows(built: readonly BuiltQuery[]) {
  return built.map((query) => [query.example.code, query.statements, query.error])
}

const resolve = (specifier: string) => import.meta.resolve(specifier)

async function drizzle(provider: 'postgresql' | 'mysql' | 'sqlite') {
  const { datamodel, blocks, views } = schemaOf(provider)
  const examples = drizzleQueries(datamodel, provider, views)
  const module = drizzleSqlModule(
    drizzleSchema(datamodel, provider, datamodel.indexes, views, blocks),
    provider,
    examples,
    resolve,
  )
  return rows(await Effect.runPromise(clientSql({ module, examples })))
}

async function kysely(provider: 'postgresql' | 'mysql' | 'sqlite') {
  const { datamodel, views } = schemaOf(provider)
  const examples = kyselyQueries(datamodel, provider, views)
  const module = kyselySqlModule(provider, examples, resolve)
  return rows(await Effect.runPromise(clientSql({ module, examples })))
}

// Each call beside the statement its library builds for it, with no database: a default
// drizzle computes is the function the schema names (`<uuid(7)>`) or one instant, so the docs
// are the same on every run.
describe('the SQL of each query', () => {
  it('builds each Drizzle query on postgresql', async () => {
    expect(await drizzle('postgresql')).toStrictEqual([
      [
        'await db.select().from(users)',
        [
          {
            sql: 'select "id", "email", "role", "created_at", "updated_at" from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(users)',
        [
          {
            sql: 'select count(*) from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.query.users.findMany({ with: { posts: true } })',
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."email" as "email", "d0"."role" as "role", "d0"."created_at" as "createdAt", "d0"."updated_at" as "updatedAt", "posts"."r" as "posts" from "users" as "d0" left join lateral(select coalesce(json_agg(row_to_json("t".*)), \'[]\') as "r" from (select "d1"."id" as "id", "d1"."title" as "title", "d1"."author_id" as "authorId" from "Post" as "d1" where "d0"."id" = "d1"."author_id") as "t") as "posts" on true',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.users.findFirst({ where: { id: 'example' } })",
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."email" as "email", "d0"."role" as "role", "d0"."created_at" as "createdAt", "d0"."updated_at" as "updatedAt" from "users" as "d0" where "d0"."id" = $1 limit $2',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(users).values({ email: 'example' })",
        [
          {
            sql: 'insert into "users" ("id", "email", "role", "created_at", "updated_at") values ($1, $2, default, $3, $4)',
            params: [
              '<uuid(7)>',
              'example',
              '2026-01-01T00:00:00.000Z',
              '2026-01-01T00:00:00.000Z',
            ],
          },
        ],
        null,
      ],
      [
        "await db.update(users).set({ email: 'example' }).where(eq(users.id, 'example'))",
        [
          {
            sql: 'update "users" set "email" = $1, "updated_at" = $2 where "users"."id" = $3',
            params: ['example', '2026-01-01T00:00:00.000Z', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(users).where(eq(users.id, 'example'))",
        [
          {
            sql: 'delete from "users" where "users"."id" = $1',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(post)',
        [
          {
            sql: 'select "id", "title", "author_id" from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(post)',
        [
          {
            sql: 'select count(*) from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.query.post.findMany({ with: { author: true } })',
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."title" as "title", "d0"."author_id" as "authorId", "author"."r" as "author" from "Post" as "d0" left join lateral(select row_to_json("t".*) "r" from (select "d1"."id" as "id", "d1"."email" as "email", "d1"."role" as "role", "d1"."created_at" as "createdAt", "d1"."updated_at" as "updatedAt" from "users" as "d1" where "d0"."author_id" = "d1"."id" limit $1) as "t") as "author" on true',
            params: [1],
          },
        ],
        null,
      ],
      [
        'await db.query.post.findFirst({ where: { id: 1 } })',
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."title" as "title", "d0"."author_id" as "authorId" from "Post" as "d0" where "d0"."id" = $1 limit $2',
            params: [1, 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(post).values({ title: 'example', authorId: 'example' })",
        [
          {
            sql: 'insert into "Post" ("id", "title", "author_id") values (default, $1, $2)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.update(post).set({ title: 'example' }).where(eq(post.id, 1))",
        [
          {
            sql: 'update "Post" set "title" = $1 where "Post"."id" = $2',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        'await db.delete(post).where(eq(post.id, 1))',
        [
          {
            sql: 'delete from "Post" where "Post"."id" = $1',
            params: [1],
          },
        ],
        null,
      ],
      [
        'await db.select().from(stock)',
        [
          {
            sql: 'select "country", "code", "amount" from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(stock)',
        [
          {
            sql: 'select count(*) from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.stock.findFirst({ where: { country: 'example', code: 'example' } })",
        [
          {
            sql: 'select "d0"."country" as "country", "d0"."code" as "code", "d0"."amount" as "amount" from "Stock" as "d0" where (("d0"."country" = $1) and ("d0"."code" = $2)) limit $3',
            params: ['example', 'example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(stock).values({ country: 'example', code: 'example', amount: 1n })",
        [
          {
            sql: 'insert into "Stock" ("country", "code", "amount") values ($1, $2, $3)',
            params: ['example', 'example', '1'],
          },
        ],
        null,
      ],
      [
        "await db.update(stock).set({ amount: 1n }).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
        [
          {
            sql: 'update "Stock" set "amount" = $1 where (("Stock"."country" = $2) and ("Stock"."code" = $3))',
            params: ['1', 'example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(stock).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
        [
          {
            sql: 'delete from "Stock" where (("Stock"."country" = $1) and ("Stock"."code" = $2))',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(log)',
        [
          {
            sql: 'select "day", "log-line" from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(log)',
        [
          {
            sql: 'select count(*) from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.log.findFirst({ where: { day: 'example', line: 'example' } })",
        [
          {
            sql: 'select "d0"."day" as "day", "d0"."log-line" as "line" from "Log" as "d0" where (("d0"."day" = $1) and ("d0"."log-line" = $2)) limit $3',
            params: ['example', 'example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(log).values({ day: 'example', line: 'example' })",
        [
          {
            sql: 'insert into "Log" ("day", "log-line") values ($1, $2)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(log).where(and(eq(log.day, 'example'), eq(log.line, 'example')))",
        [
          {
            sql: 'delete from "Log" where (("Log"."day" = $1) and ("Log"."log-line" = $2))',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(report)',
        [
          {
            sql: 'select "id", "total" from "Report"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(report)',
        [
          {
            sql: 'select count(*) from "Report"',
            params: [],
          },
        ],
        null,
      ],
    ])
  })

  it('compiles each Kysely query on postgresql', async () => {
    expect(await kysely('postgresql')).toStrictEqual([
      [
        "await db.selectFrom('users').selectAll().execute()",
        [
          {
            sql: 'select * from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('users').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('users').selectAll().where('id', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from "users" where "id" = $1',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('users').values({ id: 'example', email: 'example', updated_at: new Date('2026-01-01T00:00:00.000Z') }).execute()",
        [
          {
            sql: 'insert into "users" ("id", "email", "updated_at") values ($1, $2, $3)',
            params: ['example', 'example', '2026-01-01T00:00:00.000Z'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('users').set({ email: 'example' }).where('id', '=', 'example').execute()",
        [
          {
            sql: 'update "users" set "email" = $1 where "id" = $2',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('users').where('id', '=', 'example').execute()",
        [
          {
            sql: 'delete from "users" where "id" = $1',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').selectAll().execute()",
        [
          {
            sql: 'select * from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').selectAll().where('id', '=', 1).executeTakeFirst()",
        [
          {
            sql: 'select * from "Post" where "id" = $1',
            params: [1],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Post').values({ title: 'example', author_id: 'example' }).execute()",
        [
          {
            sql: 'insert into "Post" ("title", "author_id") values ($1, $2)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('Post').set({ title: 'example' }).where('id', '=', 1).execute()",
        [
          {
            sql: 'update "Post" set "title" = $1 where "id" = $2',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Post').where('id', '=', 1).execute()",
        [
          {
            sql: 'delete from "Post" where "id" = $1',
            params: [1],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').selectAll().execute()",
        [
          {
            sql: 'select * from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').selectAll().where('country', '=', 'example').where('code', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from "Stock" where "country" = $1 and "code" = $2',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Stock').values({ country: 'example', code: 'example', amount: 1n }).execute()",
        [
          {
            sql: 'insert into "Stock" ("country", "code", "amount") values ($1, $2, $3)',
            params: ['example', 'example', '1'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('Stock').set({ amount: 1n }).where('country', '=', 'example').where('code', '=', 'example').execute()",
        [
          {
            sql: 'update "Stock" set "amount" = $1 where "country" = $2 and "code" = $3',
            params: ['1', 'example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Stock').where('country', '=', 'example').where('code', '=', 'example').execute()",
        [
          {
            sql: 'delete from "Stock" where "country" = $1 and "code" = $2',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').selectAll().execute()",
        [
          {
            sql: 'select * from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').selectAll().where('day', '=', 'example').where('log-line', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from "Log" where "day" = $1 and "log-line" = $2',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Log').values({ day: 'example', 'log-line': 'example' }).execute()",
        [
          {
            sql: 'insert into "Log" ("day", "log-line") values ($1, $2)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Log').where('day', '=', 'example').where('log-line', '=', 'example').execute()",
        [
          {
            sql: 'delete from "Log" where "day" = $1 and "log-line" = $2',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Report').selectAll().execute()",
        [
          {
            sql: 'select * from "Report"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Report').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Report"',
            params: [],
          },
        ],
        null,
      ],
    ])
  })

  it('builds each Drizzle query on mysql', async () => {
    expect(await drizzle('mysql')).toStrictEqual([
      [
        'await db.select().from(users)',
        [
          {
            sql: 'select `id`, `email`, `role`, `created_at`, `updated_at` from `users`',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(users)',
        [
          {
            sql: 'select count(*) from `users`',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.query.users.findMany({ with: { posts: true } })',
        [
          {
            sql: "select `d0`.`id` as `id`, `d0`.`email` as `email`, `d0`.`role` as `role`, `d0`.`created_at` as `createdAt`, `d0`.`updated_at` as `updatedAt`, `posts`.`r` as `posts` from `users` as `d0` left join lateral(select coalesce(json_arrayagg(json_object('id', `id`, 'title', `title`, 'authorId', `authorId`)), json_array()) as `r` from (select `d1`.`id` as `id`, `d1`.`title` as `title`, `d1`.`author_id` as `authorId` from `Post` as `d1` where `d0`.`id` = `d1`.`author_id`) as `t`) as `posts` on true",
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.users.findFirst({ where: { id: 'example' } })",
        [
          {
            sql: 'select `d0`.`id` as `id`, `d0`.`email` as `email`, `d0`.`role` as `role`, `d0`.`created_at` as `createdAt`, `d0`.`updated_at` as `updatedAt` from `users` as `d0` where `d0`.`id` = ? limit ?',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(users).values({ email: 'example' })",
        [
          {
            sql: 'insert into `users` (`id`, `email`, `role`, `created_at`, `updated_at`) values (?, ?, default, ?, ?)',
            params: ['<uuid(7)>', 'example', '2026-01-01 00:00:00.000', '2026-01-01 00:00:00.000'],
          },
        ],
        null,
      ],
      [
        "await db.update(users).set({ email: 'example' }).where(eq(users.id, 'example'))",
        [
          {
            sql: 'update `users` set `email` = ?, `updated_at` = ? where `users`.`id` = ?',
            params: ['example', '2026-01-01 00:00:00.000', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(users).where(eq(users.id, 'example'))",
        [
          {
            sql: 'delete from `users` where `users`.`id` = ?',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(post)',
        [
          {
            sql: 'select `id`, `title`, `author_id` from `Post`',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(post)',
        [
          {
            sql: 'select count(*) from `Post`',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.query.post.findMany({ with: { author: true } })',
        [
          {
            sql: "select `d0`.`id` as `id`, `d0`.`title` as `title`, `d0`.`author_id` as `authorId`, `author`.`r` as `author` from `Post` as `d0` left join lateral(select json_object('id', `id`, 'email', `email`, 'role', `role`, 'createdAt', `createdAt`, 'updatedAt', `updatedAt`) as `r` from (select `d1`.`id` as `id`, `d1`.`email` as `email`, `d1`.`role` as `role`, `d1`.`created_at` as `createdAt`, `d1`.`updated_at` as `updatedAt` from `users` as `d1` where `d0`.`author_id` = `d1`.`id` limit ?) as `t`) as `author` on true",
            params: [1],
          },
        ],
        null,
      ],
      [
        'await db.query.post.findFirst({ where: { id: 1 } })',
        [
          {
            sql: 'select `d0`.`id` as `id`, `d0`.`title` as `title`, `d0`.`author_id` as `authorId` from `Post` as `d0` where `d0`.`id` = ? limit ?',
            params: [1, 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(post).values({ title: 'example', authorId: 'example' })",
        [
          {
            sql: 'insert into `Post` (`id`, `title`, `author_id`) values (default, ?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.update(post).set({ title: 'example' }).where(eq(post.id, 1))",
        [
          {
            sql: 'update `Post` set `title` = ? where `Post`.`id` = ?',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        'await db.delete(post).where(eq(post.id, 1))',
        [
          {
            sql: 'delete from `Post` where `Post`.`id` = ?',
            params: [1],
          },
        ],
        null,
      ],
      [
        'await db.select().from(stock)',
        [
          {
            sql: 'select `country`, `code`, `amount` from `Stock`',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(stock)',
        [
          {
            sql: 'select count(*) from `Stock`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.stock.findFirst({ where: { country: 'example', code: 'example' } })",
        [
          {
            sql: 'select `d0`.`country` as `country`, `d0`.`code` as `code`, `d0`.`amount` as `amount` from `Stock` as `d0` where ((`d0`.`country` = ?) and (`d0`.`code` = ?)) limit ?',
            params: ['example', 'example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(stock).values({ country: 'example', code: 'example', amount: 1n })",
        [
          {
            sql: 'insert into `Stock` (`country`, `code`, `amount`) values (?, ?, ?)',
            params: ['example', 'example', '1'],
          },
        ],
        null,
      ],
      [
        "await db.update(stock).set({ amount: 1n }).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
        [
          {
            sql: 'update `Stock` set `amount` = ? where ((`Stock`.`country` = ?) and (`Stock`.`code` = ?))',
            params: ['1', 'example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(stock).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
        [
          {
            sql: 'delete from `Stock` where ((`Stock`.`country` = ?) and (`Stock`.`code` = ?))',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(log)',
        [
          {
            sql: 'select `day`, `log-line` from `Log`',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(log)',
        [
          {
            sql: 'select count(*) from `Log`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.log.findFirst({ where: { day: 'example', line: 'example' } })",
        [
          {
            sql: 'select `d0`.`day` as `day`, `d0`.`log-line` as `line` from `Log` as `d0` where ((`d0`.`day` = ?) and (`d0`.`log-line` = ?)) limit ?',
            params: ['example', 'example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(log).values({ day: 'example', line: 'example' })",
        [
          {
            sql: 'insert into `Log` (`day`, `log-line`) values (?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(log).where(and(eq(log.day, 'example'), eq(log.line, 'example')))",
        [
          {
            sql: 'delete from `Log` where ((`Log`.`day` = ?) and (`Log`.`log-line` = ?))',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(report)',
        [
          {
            sql: 'select `id`, `total` from `Report`',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(report)',
        [
          {
            sql: 'select count(*) from `Report`',
            params: [],
          },
        ],
        null,
      ],
    ])
  })

  it('compiles each Kysely query on mysql', async () => {
    expect(await kysely('mysql')).toStrictEqual([
      [
        "await db.selectFrom('users').selectAll().execute()",
        [
          {
            sql: 'select * from `users`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('users').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as `count` from `users`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('users').selectAll().where('id', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from `users` where `id` = ?',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('users').values({ id: 'example', email: 'example', updated_at: new Date('2026-01-01T00:00:00.000Z') }).execute()",
        [
          {
            sql: 'insert into `users` (`id`, `email`, `updated_at`) values (?, ?, ?)',
            params: ['example', 'example', '2026-01-01T00:00:00.000Z'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('users').set({ email: 'example' }).where('id', '=', 'example').execute()",
        [
          {
            sql: 'update `users` set `email` = ? where `id` = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('users').where('id', '=', 'example').execute()",
        [
          {
            sql: 'delete from `users` where `id` = ?',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').selectAll().execute()",
        [
          {
            sql: 'select * from `Post`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as `count` from `Post`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').selectAll().where('id', '=', 1).executeTakeFirst()",
        [
          {
            sql: 'select * from `Post` where `id` = ?',
            params: [1],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Post').values({ title: 'example', author_id: 'example' }).execute()",
        [
          {
            sql: 'insert into `Post` (`title`, `author_id`) values (?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('Post').set({ title: 'example' }).where('id', '=', 1).execute()",
        [
          {
            sql: 'update `Post` set `title` = ? where `id` = ?',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Post').where('id', '=', 1).execute()",
        [
          {
            sql: 'delete from `Post` where `id` = ?',
            params: [1],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').selectAll().execute()",
        [
          {
            sql: 'select * from `Stock`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as `count` from `Stock`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').selectAll().where('country', '=', 'example').where('code', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from `Stock` where `country` = ? and `code` = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Stock').values({ country: 'example', code: 'example', amount: 1n }).execute()",
        [
          {
            sql: 'insert into `Stock` (`country`, `code`, `amount`) values (?, ?, ?)',
            params: ['example', 'example', '1'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('Stock').set({ amount: 1n }).where('country', '=', 'example').where('code', '=', 'example').execute()",
        [
          {
            sql: 'update `Stock` set `amount` = ? where `country` = ? and `code` = ?',
            params: ['1', 'example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Stock').where('country', '=', 'example').where('code', '=', 'example').execute()",
        [
          {
            sql: 'delete from `Stock` where `country` = ? and `code` = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').selectAll().execute()",
        [
          {
            sql: 'select * from `Log`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as `count` from `Log`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').selectAll().where('day', '=', 'example').where('log-line', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from `Log` where `day` = ? and `log-line` = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Log').values({ day: 'example', 'log-line': 'example' }).execute()",
        [
          {
            sql: 'insert into `Log` (`day`, `log-line`) values (?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Log').where('day', '=', 'example').where('log-line', '=', 'example').execute()",
        [
          {
            sql: 'delete from `Log` where `day` = ? and `log-line` = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Report').selectAll().execute()",
        [
          {
            sql: 'select * from `Report`',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Report').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as `count` from `Report`',
            params: [],
          },
        ],
        null,
      ],
    ])
  })

  it('builds each Drizzle query on sqlite', async () => {
    expect(await drizzle('sqlite')).toStrictEqual([
      [
        'await db.select().from(users)',
        [
          {
            sql: 'select "id", "email", "role", "created_at", "updated_at" from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(users)',
        [
          {
            sql: 'select count(*) from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.query.users.findMany({ with: { posts: true } })',
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."email" as "email", "d0"."role" as "role", "d0"."created_at" as "createdAt", "d0"."updated_at" as "updatedAt", (select json_group_array(json_object(\'id\', "id", \'title\', "title", \'authorId\', "authorId")) as "r" from (select "d1"."id" as "id", "d1"."title" as "title", "d1"."author_id" as "authorId" from "Post" as "d1" where "d0"."id" = "d1"."author_id") as "t") as "posts" from "users" as "d0"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.users.findFirst({ where: { id: 'example' } })",
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."email" as "email", "d0"."role" as "role", "d0"."created_at" as "createdAt", "d0"."updated_at" as "updatedAt" from "users" as "d0" where "d0"."id" = ? limit ?',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(users).values({ email: 'example' })",
        [
          {
            sql: 'insert into "users" ("id", "email", "role", "created_at", "updated_at") values (?, ?, ?, ?, ?)',
            params: [
              '<uuid(7)>',
              'example',
              'member',
              '2026-01-01T00:00:00.000+00:00',
              '2026-01-01T00:00:00.000+00:00',
            ],
          },
        ],
        null,
      ],
      [
        "await db.update(users).set({ email: 'example' }).where(eq(users.id, 'example'))",
        [
          {
            sql: 'update "users" set "email" = ?, "updated_at" = ? where "users"."id" = ?',
            params: ['example', '2026-01-01T00:00:00.000+00:00', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(users).where(eq(users.id, 'example'))",
        [
          {
            sql: 'delete from "users" where "users"."id" = ?',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(post)',
        [
          {
            sql: 'select "id", "title", "author_id" from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(post)',
        [
          {
            sql: 'select count(*) from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.query.post.findMany({ with: { author: true } })',
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."title" as "title", "d0"."author_id" as "authorId", (select json_object(\'id\', "id", \'email\', "email", \'role\', "role", \'createdAt\', "createdAt", \'updatedAt\', "updatedAt") as "r" from (select "d1"."id" as "id", "d1"."email" as "email", "d1"."role" as "role", "d1"."created_at" as "createdAt", "d1"."updated_at" as "updatedAt" from "users" as "d1" where "d0"."author_id" = "d1"."id" limit ?) as "t") as "author" from "Post" as "d0"',
            params: [1],
          },
        ],
        null,
      ],
      [
        'await db.query.post.findFirst({ where: { id: 1 } })',
        [
          {
            sql: 'select "d0"."id" as "id", "d0"."title" as "title", "d0"."author_id" as "authorId" from "Post" as "d0" where "d0"."id" = ? limit ?',
            params: [1, 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(post).values({ title: 'example', authorId: 'example' })",
        [
          {
            sql: 'insert into "Post" ("id", "title", "author_id") values (null, ?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.update(post).set({ title: 'example' }).where(eq(post.id, 1))",
        [
          {
            sql: 'update "Post" set "title" = ? where "Post"."id" = ?',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        'await db.delete(post).where(eq(post.id, 1))',
        [
          {
            sql: 'delete from "Post" where "Post"."id" = ?',
            params: [1],
          },
        ],
        null,
      ],
      [
        'await db.select().from(stock)',
        [
          {
            sql: 'select "country", "code", "amount" from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(stock)',
        [
          {
            sql: 'select count(*) from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.stock.findFirst({ where: { country: 'example', code: 'example' } })",
        [
          {
            sql: 'select "d0"."country" as "country", "d0"."code" as "code", "d0"."amount" as "amount" from "Stock" as "d0" where (("d0"."country" = ?) and ("d0"."code" = ?)) limit ?',
            params: ['example', 'example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(stock).values({ country: 'example', code: 'example', amount: 1n })",
        [
          {
            sql: 'insert into "Stock" ("country", "code", "amount") values (?, ?, ?)',
            params: ['example', 'example', '1'],
          },
        ],
        null,
      ],
      [
        "await db.update(stock).set({ amount: 1n }).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
        [
          {
            sql: 'update "Stock" set "amount" = ? where (("Stock"."country" = ?) and ("Stock"."code" = ?))',
            params: ['1', 'example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(stock).where(and(eq(stock.country, 'example'), eq(stock.code, 'example')))",
        [
          {
            sql: 'delete from "Stock" where (("Stock"."country" = ?) and ("Stock"."code" = ?))',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(log)',
        [
          {
            sql: 'select "day", "log-line" from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(log)',
        [
          {
            sql: 'select count(*) from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.query.log.findFirst({ where: { day: 'example', line: 'example' } })",
        [
          {
            sql: 'select "d0"."day" as "day", "d0"."log-line" as "line" from "Log" as "d0" where (("d0"."day" = ?) and ("d0"."log-line" = ?)) limit ?',
            params: ['example', 'example', 1],
          },
        ],
        null,
      ],
      [
        "await db.insert(log).values({ day: 'example', line: 'example' })",
        [
          {
            sql: 'insert into "Log" ("day", "log-line") values (?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.delete(log).where(and(eq(log.day, 'example'), eq(log.line, 'example')))",
        [
          {
            sql: 'delete from "Log" where (("Log"."day" = ?) and ("Log"."log-line" = ?))',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        'await db.select().from(report)',
        [
          {
            sql: 'select "id", "total" from "Report"',
            params: [],
          },
        ],
        null,
      ],
      [
        'await db.select({ count: count() }).from(report)',
        [
          {
            sql: 'select count(*) from "Report"',
            params: [],
          },
        ],
        null,
      ],
    ])
  })

  it('compiles each Kysely query on sqlite', async () => {
    expect(await kysely('sqlite')).toStrictEqual([
      [
        "await db.selectFrom('users').selectAll().execute()",
        [
          {
            sql: 'select * from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('users').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "users"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('users').selectAll().where('id', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from "users" where "id" = ?',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('users').values({ id: 'example', email: 'example', created_at: '2026-01-01T00:00:00.000+00:00', updated_at: '2026-01-01T00:00:00.000+00:00' }).execute()",
        [
          {
            sql: 'insert into "users" ("id", "email", "created_at", "updated_at") values (?, ?, ?, ?)',
            params: [
              'example',
              'example',
              '2026-01-01T00:00:00.000+00:00',
              '2026-01-01T00:00:00.000+00:00',
            ],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('users').set({ email: 'example' }).where('id', '=', 'example').execute()",
        [
          {
            sql: 'update "users" set "email" = ? where "id" = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('users').where('id', '=', 'example').execute()",
        [
          {
            sql: 'delete from "users" where "id" = ?',
            params: ['example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').selectAll().execute()",
        [
          {
            sql: 'select * from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Post"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Post').selectAll().where('id', '=', 1).executeTakeFirst()",
        [
          {
            sql: 'select * from "Post" where "id" = ?',
            params: [1],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Post').values({ title: 'example', author_id: 'example' }).execute()",
        [
          {
            sql: 'insert into "Post" ("title", "author_id") values (?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('Post').set({ title: 'example' }).where('id', '=', 1).execute()",
        [
          {
            sql: 'update "Post" set "title" = ? where "id" = ?',
            params: ['example', 1],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Post').where('id', '=', 1).execute()",
        [
          {
            sql: 'delete from "Post" where "id" = ?',
            params: [1],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').selectAll().execute()",
        [
          {
            sql: 'select * from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Stock"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Stock').selectAll().where('country', '=', 'example').where('code', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from "Stock" where "country" = ? and "code" = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Stock').values({ country: 'example', code: 'example', amount: 1n }).execute()",
        [
          {
            sql: 'insert into "Stock" ("country", "code", "amount") values (?, ?, ?)',
            params: ['example', 'example', '1'],
          },
        ],
        null,
      ],
      [
        "await db.updateTable('Stock').set({ amount: 1n }).where('country', '=', 'example').where('code', '=', 'example').execute()",
        [
          {
            sql: 'update "Stock" set "amount" = ? where "country" = ? and "code" = ?',
            params: ['1', 'example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Stock').where('country', '=', 'example').where('code', '=', 'example').execute()",
        [
          {
            sql: 'delete from "Stock" where "country" = ? and "code" = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').selectAll().execute()",
        [
          {
            sql: 'select * from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Log"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Log').selectAll().where('day', '=', 'example').where('log-line', '=', 'example').executeTakeFirst()",
        [
          {
            sql: 'select * from "Log" where "day" = ? and "log-line" = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.insertInto('Log').values({ day: 'example', 'log-line': 'example' }).execute()",
        [
          {
            sql: 'insert into "Log" ("day", "log-line") values (?, ?)',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.deleteFrom('Log').where('day', '=', 'example').where('log-line', '=', 'example').execute()",
        [
          {
            sql: 'delete from "Log" where "day" = ? and "log-line" = ?',
            params: ['example', 'example'],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Report').selectAll().execute()",
        [
          {
            sql: 'select * from "Report"',
            params: [],
          },
        ],
        null,
      ],
      [
        "await db.selectFrom('Report').select((eb) => eb.fn.countAll().as('count')).executeTakeFirstOrThrow()",
        [
          {
            sql: 'select count(*) as "count" from "Report"',
            params: [],
          },
        ],
        null,
      ],
    ])
  })

  it('says why, for a query the library refuses', async () => {
    const examples = [
      {
        model: 'User',
        name: 'findMany',
        description: 'Every row with its relations',
        code: 'await db.selectFrom().execute()',
        build: 'db.selectFrom().compile()',
      },
    ]
    const module = kyselySqlModule('postgresql', examples, resolve)
    const built = await Effect.runPromise(clientSql({ module, examples }))
    expect(rows(built)).toStrictEqual([
      ['await db.selectFrom().execute()', null, 'invalid aliased expression: undefined'],
    ])
  })

  it('fails where the module does not load', async () => {
    const exit = await Effect.runPromiseExit(
      clientSql({ module: 'export const = 1', examples: [] }),
    )
    expect(String(exit).includes('the module that builds the SQL does not load')).toBe(true)
  })

  it('fails where the module holds no statement for a query', async () => {
    const { datamodel, views } = schemaOf('postgresql')
    const examples = kyselyQueries(datamodel, 'postgresql', views)
    const module = kyselySqlModule('postgresql', [], resolve)
    const exit = await Effect.runPromiseExit(clientSql({ module, examples }))
    expect(
      String(exit).includes(
        'the module that builds the SQL does not hold a statement for each query',
      ),
    ).toBe(true)
  })
})
