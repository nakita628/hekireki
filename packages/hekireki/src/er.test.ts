import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { erDiagram } from './er.js'

const dirs: string[] = []

function tmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-er-'))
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

const MERMAID = `\`\`\`mermaid
erDiagram
    user ||--o{ app_post : "(id) - (authorId)"
    user {
        string id PK
    }
    app_post {
        string id PK
        string authorId FK
    }
\`\`\``

describe('erDiagram', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes the Mermaid diagram of a Prisma schema given as text', async () => {
    await expect(erDiagram({ schema: SCHEMA, format: 'md' })).resolves.toBe(MERMAID)
  })

  it('reads the schema from a file, and writes it as DBML', async () => {
    const file = path.join(tmp(), 'schema.prisma')
    writeFileSync(file, SCHEMA)
    await expect(erDiagram({ schema: file, format: 'dbml' })).resolves.toBe(`Table user {
  id String [pk]
}

Table app_post {
  id String [pk]
  author_id String [not null]
}

Ref app_post_author_id_fk: app_post.author_id > user.id [delete: cascade]`)
  })

  it('draws an SVG in the theme and the wire style it is given', async () => {
    const light = await erDiagram({ schema: SCHEMA, format: 'svg' })
    const dark = await erDiagram({ schema: SCHEMA, format: 'svg', theme: 'dark' })
    const orthogonal = await erDiagram({ schema: SCHEMA, format: 'svg', wireStyle: 'orthogonal' })
    expect([light.slice(0, 4), dark.slice(0, 4), orthogonal.slice(0, 4)]).toStrictEqual([
      '<svg',
      '<svg',
      '<svg',
    ])
    expect(new Set([light, dark, orthogonal]).size).toBe(3)
  })

  it('draws a PNG as its bytes', async () => {
    const png = await erDiagram({ schema: SCHEMA, format: 'png' })
    expect([...png.subarray(0, 8)]).toStrictEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })

  it('rejects a format it does not write', async () => {
    await expect(erDiagram({ schema: SCHEMA, format: 'pdf' as never })).rejects.toThrow(
      new Error('format for Hekireki-ER is one of md, dbml, png, svg; "pdf" is none of them.'),
    )
  })

  it('rejects an option the format does not read, as the generator block does', async () => {
    await expect(erDiagram({ schema: SCHEMA, format: 'md', theme: 'dark' })).rejects.toThrow(
      new Error('Hekireki-ER does not read "theme" for the md format; .md takes no options.'),
    )
  })

  it('rejects a wire style that is neither of the two', async () => {
    await expect(
      erDiagram({ schema: SCHEMA, format: 'svg', wireStyle: 'bent' as never }),
    ).rejects.toThrow(
      new Error('wireStyle for Hekireki-ER is "curved" or "orthogonal"; "bent" is neither.'),
    )
  })

  it('rejects with the path of a schema that is not there', async () => {
    const file = path.join(tmp(), 'schema.prisma')
    await expect(erDiagram({ schema: file, format: 'md' })).rejects.toThrow(
      new Error(`Schema not found: ${file}`),
    )
  })

  it('rejects with what Prisma says of a schema it refuses', async () => {
    await expect(
      erDiagram({ schema: 'model Post {\n  id Int\n}\n', format: 'md' }),
    ).rejects.toThrow(/Each model must have at least one unique criteria/u)
  })
})
