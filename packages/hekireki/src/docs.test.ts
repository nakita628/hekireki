import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { schemaDocs } from './docs.js'

const dirs: string[] = []

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-docs-'))
  dirs.push(dir)
  return dir
}

const SCHEMA = `datasource db {
  provider = "sqlite"
}

model User {
  id    String @id
  posts Post[]

  @@map("user")
}

model Post {
  id       String @id
  authorId String @map("author_id")
  author   User   @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@map("app_post")
}
`

describe('schemaDocs', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns the docs of a Prisma schema given as text, written nowhere', async () => {
    const files = await schemaDocs({ schema: SCHEMA, client: 'drizzle' })
    expect(files.map((file) => file.path)).toStrictEqual([
      'README.md',
      'er.svg',
      'tables/User.svg',
      'tables/Post.svg',
    ])
    expect(files[0]?.content).toBe(`# Schema docs

![ER diagram](er.svg)

<details>
<summary>The whole schema as SQL</summary>

\`\`\`sql
CREATE TABLE "user" (
    "id" TEXT NOT NULL PRIMARY KEY
);

CREATE TABLE "app_post" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "author_id" TEXT NOT NULL,
    CONSTRAINT "app_post_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
\`\`\`

</details>

## Contents

| Model               | Table      | Description |
| ------------------- | ---------- | ----------- |
| [User](#model-User) | \`user\`     |             |
| [Post](#model-Post) | \`app_post\` |             |

## Models

<a id="model-User"></a>

### User

Table \`user\`.

![User and the models it relates to](tables/User.svg)

| Field | Type     | Constraints | Default | Description |
| ----- | -------- | ----------- | ------- | ----------- |
| \`id\`  | \`String\` | PK NOT NULL |         |             |

#### Referenced by

- \`id\` ← [Post.authorId](#model-Post) (one-to-many, on delete Cascade)

#### Definition

\`\`\`sql
CREATE TABLE "user" (
    "id" TEXT NOT NULL PRIMARY KEY
);
\`\`\`

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

\`\`\`ts
await db.select().from(user);
\`\`\`

\`\`\`sql
select
  "id"
from
  "user"
\`\`\`

**count**: How many rows there are

\`\`\`ts
await db.select({ count: count() }).from(user);
\`\`\`

\`\`\`sql
select
  count(*)
from
  "user"
\`\`\`

**findMany**: Every row with its relations

\`\`\`ts
await db.query.user.findMany({ with: { posts: true } });
\`\`\`

\`\`\`sql
select
  "d0"."id" as "id",
  (
    select
      json_group_array(json_object('id', "id", 'authorId', "authorId")) as "r"
    from
      (
        select
          "d1"."id" as "id",
          "d1"."author_id" as "authorId"
        from
          "app_post" as "d1"
        where
          "d0"."id" = "d1"."author_id"
      ) as "t"
  ) as "posts"
from
  "user" as "d0"
\`\`\`

**findFirst**: One row by what is unique to it

\`\`\`ts
await db.query.user.findFirst({ where: { id: "example" } });
\`\`\`

\`\`\`sql
select
  "d0"."id" as "id"
from
  "user" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
\`\`\`

**insert**: Create a row

\`\`\`ts
await db.insert(user).values({ id: "example" });
\`\`\`

\`\`\`sql
insert into
  "user" ("id")
values
  (?)
-- params: ["example"]
\`\`\`

**delete**: Delete a row

\`\`\`ts
await db.delete(user).where(eq(user.id, "example"));
\`\`\`

\`\`\`sql
delete from "user"
where
  "user"."id" = ?
-- params: ["example"]
\`\`\`

</details>

<a id="model-Post"></a>

### Post

Table \`app_post\`.

![Post and the models it relates to](tables/Post.svg)

| Field                    | Type     | Constraints                       | Default | Description |
| ------------------------ | -------- | --------------------------------- | ------- | ----------- |
| \`id\`                     | \`String\` | PK NOT NULL                       |         |             |
| \`authorId\` (\`author_id\`) | \`String\` | NOT NULL → [User.id](#model-User) |         |             |

#### References

- \`authorId\` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Definition

\`\`\`sql
CREATE TABLE "app_post" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "author_id" TEXT NOT NULL,
    CONSTRAINT "app_post_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
\`\`\`

<details>
<summary>Queries and their SQL</summary>

**select**: Every row

\`\`\`ts
await db.select().from(appPost);
\`\`\`

\`\`\`sql
select
  "id",
  "author_id"
from
  "app_post"
\`\`\`

**count**: How many rows there are

\`\`\`ts
await db.select({ count: count() }).from(appPost);
\`\`\`

\`\`\`sql
select
  count(*)
from
  "app_post"
\`\`\`

**findMany**: Every row with its relations

\`\`\`ts
await db.query.appPost.findMany({ with: { author: true } });
\`\`\`

\`\`\`sql
select
  "d0"."id" as "id",
  "d0"."author_id" as "authorId",
  (
    select
      json_object('id', "id") as "r"
    from
      (
        select
          "d1"."id" as "id"
        from
          "user" as "d1"
        where
          "d0"."author_id" = "d1"."id"
        limit
          ?
      ) as "t"
  ) as "author"
from
  "app_post" as "d0"
-- params: [1]
\`\`\`

**findFirst**: One row by what is unique to it

\`\`\`ts
await db.query.appPost.findFirst({ where: { id: "example" } });
\`\`\`

\`\`\`sql
select
  "d0"."id" as "id",
  "d0"."author_id" as "authorId"
from
  "app_post" as "d0"
where
  "d0"."id" = ?
limit
  ?
-- params: ["example",1]
\`\`\`

**insert**: Create a row

\`\`\`ts
await db.insert(appPost).values({ id: "example", authorId: "example" });
\`\`\`

\`\`\`sql
insert into
  "app_post" ("id", "author_id")
values
  (?, ?)
-- params: ["example","example"]
\`\`\`

**delete**: Delete a row

\`\`\`ts
await db.delete(appPost).where(eq(appPost.id, "example"));
\`\`\`

\`\`\`sql
delete from "app_post"
where
  "app_post"."id" = ?
-- params: ["example"]
\`\`\`

</details>
`)
  })

  it('reads the schema from a file, and draws in the theme it is given', async () => {
    const file = path.join(tmp(), 'schema.prisma')
    writeFileSync(file, SCHEMA)
    const light = await schemaDocs({ schema: file, client: 'kysely' })
    const dark = await schemaDocs({ schema: file, client: 'kysely', theme: 'dark' })
    expect(
      dark.map((drawn, index) => [drawn.path, drawn.content === light[index]?.content]),
    ).toStrictEqual([
      ['README.md', true],
      ['er.svg', false],
      ['tables/User.svg', false],
      ['tables/Post.svg', false],
    ])
  })

  it('rejects a client it does not write queries in', async () => {
    await expect(schemaDocs({ schema: SCHEMA, client: 'typeorm' as never })).rejects.toThrow(
      new Error('client for Hekireki-Docs is "typeorm"; it takes prisma, drizzle, kysely.'),
    )
  })

  it('rejects with the path of a schema that is not there', async () => {
    const file = path.join(tmp(), 'schema.prisma')
    await expect(schemaDocs({ schema: file })).rejects.toThrow(
      new Error(`Schema not found: ${file}`),
    )
  })
})
