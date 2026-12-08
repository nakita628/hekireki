import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import type { GetDMMFError } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { ddlBySubject, docsMarkdown } from './docs.js'

function datamodel(schema: string) {
  const result: DMMF.Document | GetDMMFError = getDMMF({
    datamodel: [['schema.prisma', `datasource db {\n  provider = "postgresql"\n}\n${schema}`]],
  })
  if ('type' in result) throw new Error(result.error.message)
  return result.datamodel
}

const SCHEMA = `
/// Who writes.
model User {
  id    Int    @id @default(autoincrement())
  /// Where to write to.
  email String @unique @db.VarChar(255)
  role  Role   @default(USER)
  posts Post[]

  @@map("users")
}

model Post {
  id        Int      @id @default(autoincrement())
  title     String?
  authorId  Int      @map("author_id")
  author    User     @relation(fields: [authorId], references: [id], onDelete: Cascade)
  tags      Tag[]
  updatedAt DateTime @updatedAt

  @@index([authorId])
}

model Tag {
  id    Int    @id
  posts Post[]
}

model Note {
  id Int @id
}

enum Role {
  USER
  ADMIN @map("admin")

  @@map("role")
}
`

const NOTE = `
model Note {
  id Int @id
}
`

describe('docsMarkdown', () => {
  // Every model and enum is listed under the name the database has for it; a field shows its
  // column, type, constraints, default and comment; a relation is read from both ends, an implicit
  // many-to-many through its join table; only a model with a relation links a diagram.
  it('writes the whole page, and leaves the SQL out when there is none', () => {
    expect(docsMarkdown({ datamodel: datamodel(SCHEMA), statements: [], queries: [] }))
      .toBe(`# Schema docs

![ER diagram](er.svg)

## Contents

| Model | Table | Description |
| --- | --- | --- |
| [User](#model-User) | \`users\` | Who writes. |
| [Post](#model-Post) | \`Post\` |  |
| [Tag](#model-Tag) | \`Tag\` |  |
| [Note](#model-Note) | \`Note\` |  |

| Enum | Name in the database | Description |
| --- | --- | --- |
| [Role](#enum-Role) | \`role\` |  |

## Models

<a id="model-User"></a>

### User

Table \`users\`. Who writes.

![User and the models it relates to](tables/User.svg)

| Field | Type | Constraints | Default | Description |
| --- | --- | --- | --- | --- |
| \`id\` | \`Int\` | PK NOT NULL | \`autoincrement()\` |  |
| \`email\` | \`String\` \`@db.VarChar(255)\` | UNIQUE NOT NULL |  | Where to write to. |
| \`role\` | [\`Role\`](#enum-Role) | NOT NULL | \`USER\` |  |

#### Referenced by

- \`id\` ← [Post.authorId](#model-Post) (one-to-many, on delete Cascade)

<a id="model-Post"></a>

### Post

![Post and the models it relates to](tables/Post.svg)

| Field | Type | Constraints | Default | Description |
| --- | --- | --- | --- | --- |
| \`id\` | \`Int\` | PK NOT NULL | \`autoincrement()\` |  |
| \`title\` | \`String\` | NULL |  |  |
| \`authorId\` (\`author_id\`) | \`Int\` | NOT NULL → [User.id](#model-User) |  |  |
| \`updatedAt\` | \`DateTime\` | NOT NULL | \`@updatedAt\` |  |

#### Indexes

- \`@@index([authorId])\`

#### References

- \`authorId\` → [User.id](#model-User) (many-to-one, on delete Cascade)

#### Many to many

- \`tags\` ↔ [Tag.posts](#model-Tag) through \`_PostToTag\`

<a id="model-Tag"></a>

### Tag

![Tag and the models it relates to](tables/Tag.svg)

| Field | Type | Constraints | Default | Description |
| --- | --- | --- | --- | --- |
| \`id\` | \`Int\` | PK NOT NULL |  |  |

#### Many to many

- \`posts\` ↔ [Post.tags](#model-Post) through \`_PostToTag\`

<a id="model-Note"></a>

### Note

| Field | Type | Constraints | Default | Description |
| --- | --- | --- | --- | --- |
| \`id\` | \`Int\` | PK NOT NULL |  |  |

## Enums

<a id="enum-Role"></a>

### Role

Type \`role\`.

- \`USER\`
- \`ADMIN\` (\`admin\`)
`)
  })

  it('puts each statement under what it defines, and every one at the top', () => {
    const schema = `
model User {
  id   Int  @id
  role Role

  @@map("users")
}

enum Role {
  USER
  ADMIN @map("admin")

  @@map("role")
}
`
    const statements = [
      "CREATE TYPE \"role\" AS ENUM ('USER', 'admin');",
      'CREATE TABLE "users" (\n    "id" SERIAL NOT NULL\n);',
      'CREATE UNIQUE INDEX "users_email_key" ON "users"("email");',
    ]
    expect(docsMarkdown({ datamodel: datamodel(schema), statements, queries: [] }))
      .toBe(`# Schema docs

![ER diagram](er.svg)

<details>
<summary>The whole schema as SQL</summary>

\`\`\`sql
CREATE TYPE "role" AS ENUM ('USER', 'admin');

CREATE TABLE "users" (
    "id" SERIAL NOT NULL
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
\`\`\`

</details>

## Contents

| Model | Table | Description |
| --- | --- | --- |
| [User](#model-User) | \`users\` |  |

| Enum | Name in the database | Description |
| --- | --- | --- |
| [Role](#enum-Role) | \`role\` |  |

## Models

<a id="model-User"></a>

### User

Table \`users\`.

| Field | Type | Constraints | Default | Description |
| --- | --- | --- | --- | --- |
| \`id\` | \`Int\` | PK NOT NULL |  |  |
| \`role\` | [\`Role\`](#enum-Role) | NOT NULL |  |  |

#### Definition

\`\`\`sql
CREATE TABLE "users" (
    "id" SERIAL NOT NULL
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
\`\`\`

## Enums

<a id="enum-Role"></a>

### Role

Type \`role\`.

- \`USER\`
- \`ADMIN\` (\`admin\`)

#### Definition

\`\`\`sql
CREATE TYPE "role" AS ENUM ('USER', 'admin');
\`\`\`
`)
  })
})

describe('docsMarkdown queries', () => {
  const example = (name: string, code: string) => ({
    model: 'Note',
    name,
    description: `The ${name}`,
    code,
  })

  it('shows each query beside the SQL it sends, with the values bound', () => {
    const markdown = docsMarkdown({
      datamodel: datamodel(NOTE),
      statements: [],
      queries: [
        {
          example: example('findMany', 'await prisma.note.findMany()'),
          statements: [{ sql: 'SELECT "id" FROM "Note" OFFSET $1', params: ['0'] }],
          error: null,
        },
        {
          example: example('count', 'await prisma.note.count()'),
          statements: null,
          error: 'unsupported',
        },
      ],
    })
    expect(markdown).toBe(`# Schema docs

![ER diagram](er.svg)

## Contents

| Model | Table | Description |
| --- | --- | --- |
| [Note](#model-Note) | \`Note\` |  |

## Models

<a id="model-Note"></a>

### Note

| Field | Type | Constraints | Default | Description |
| --- | --- | --- | --- | --- |
| \`id\` | \`Int\` | PK NOT NULL |  |  |

<details>
<summary>Queries and their SQL</summary>

**findMany**: The findMany

\`\`\`ts
await prisma.note.findMany()
\`\`\`

\`\`\`sql
SELECT "id" FROM "Note" OFFSET $1
-- params: ["0"]
\`\`\`

**count**: The count

\`\`\`ts
await prisma.note.count()
\`\`\`

> The query compiler refused it: unsupported

</details>
`)
  })

  it('shows the calls alone where there is no SQL to show', () => {
    const markdown = docsMarkdown({
      datamodel: datamodel(NOTE),
      statements: [],
      queries: [
        {
          example: example('findMany', 'await prisma.note.findMany()'),
          statements: null,
          error: null,
        },
      ],
    })
    expect(markdown).toBe(`# Schema docs

![ER diagram](er.svg)

## Contents

| Model | Table | Description |
| --- | --- | --- |
| [Note](#model-Note) | \`Note\` |  |

## Models

<a id="model-Note"></a>

### Note

| Field | Type | Constraints | Default | Description |
| --- | --- | --- | --- | --- |
| \`id\` | \`Int\` | PK NOT NULL |  |  |

<details>
<summary>Queries</summary>

**findMany**: The findMany

\`\`\`ts
await prisma.note.findMany()
\`\`\`

</details>
`)
  })
})

describe('ddlBySubject', () => {
  it('groups the statements by the table or type they define, in every quoting', () => {
    const grouped = ddlBySubject([
      'CREATE SCHEMA IF NOT EXISTS "public";',
      'CREATE TYPE "Role" AS ENUM (\'USER\');',
      'CREATE TABLE "auth"."User" ("id" TEXT);',
      'CREATE TABLE `Post` (`id` INTEGER);',
      'CREATE INDEX "User_email_idx" ON "auth"."User"("email");',
      'ALTER TABLE `Post` ADD CONSTRAINT `Post_fkey` FOREIGN KEY (`id`) REFERENCES `User`(`id`);',
    ])
    expect([...grouped]).toStrictEqual([
      ['enum:Role', ['CREATE TYPE "Role" AS ENUM (\'USER\');']],
      [
        'table:User',
        [
          'CREATE TABLE "auth"."User" ("id" TEXT);',
          'CREATE INDEX "User_email_idx" ON "auth"."User"("email");',
        ],
      ],
      [
        'table:Post',
        [
          'CREATE TABLE `Post` (`id` INTEGER);',
          'ALTER TABLE `Post` ADD CONSTRAINT `Post_fkey` FOREIGN KEY (`id`) REFERENCES `User`(`id`);',
        ],
      ],
    ])
  })
})
