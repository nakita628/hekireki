import { describe, expect, it } from 'vite-plus/test'

import {
  PRISMA_STRING,
  prismaBlocks,
  prismaString,
  relationMaps,
  relationMode,
  viewNames,
} from './schema-text.js'

describe('prismaString', () => {
  it.each([
    ['"plain"', 'plain'],
    [String.raw`"say \"hi\""`, 'say "hi"'],
    [String.raw`"C:\\temp"`, String.raw`C:\temp`],
    [String.raw`"a\tb\nc"`, 'a\tb\nc'],
    [String.raw`"caf\u00e9"`, 'café'],
    ['""', ''],
  ])('%s: %j', (literal, expected) => {
    expect(prismaString(literal)).toBe(expected)
  })
})

describe('PRISMA_STRING', () => {
  it('finds a literal up to the quote that closes it', () => {
    expect(
      String.raw`@map("a \"b\"") @default("c")`.match(new RegExp(PRISMA_STRING, 'gu')),
    ).toStrictEqual([String.raw`"a \"b\""`, '"c"'])
  })
})

describe('prismaBlocks', () => {
  it('is each block with its lines, comments cut', () => {
    expect(
      prismaBlocks(`// The schema of the app.
datasource db {
  provider = "postgresql" // the one we run
}

/// An account.
model Account {
  id  Int    @id
  url String @default("https://example.com") // a link
}
`),
    ).toStrictEqual([
      { keyword: 'datasource', name: 'db', lines: ['provider = "postgresql"'] },
      {
        keyword: 'model',
        name: 'Account',
        lines: ['id  Int    @id', 'url String @default("https://example.com")'],
      },
    ])
  })

  it('takes a block that is not closed up to the end, and Windows line endings', () => {
    expect(prismaBlocks('enum Role {\r\n  ADMIN\r\n  USER')).toStrictEqual([
      { keyword: 'enum', name: 'Role', lines: ['ADMIN', 'USER'] },
    ])
  })

  it('is none for a text without a block', () => {
    expect(prismaBlocks('')).toStrictEqual([])
  })
})

describe('relationMaps', () => {
  it('names each foreign key that has a map, by its model and field', () => {
    const blocks = prismaBlocks(`
model Post {
  authorId Int
  editorId Int
  author   User @relation("author, map: \\"not this\\"", fields: [authorId], references: [id], map: "post_author_fk")
  editor   User @relation("editor", fields: [editorId], references: [id])
}

view Report {
  user User @relation(fields: [userId], references: [id], map: "not_a_table")
}
`)
    expect(relationMaps(blocks)).toStrictEqual(new Map([['Post.author', 'post_author_fk']]))
  })
})

describe('relationMode', () => {
  it('is the one the datasource names, or foreignKeys', () => {
    expect(
      relationMode(
        prismaBlocks('datasource db {\n  provider = "mysql"\n  relationMode = "prisma"\n}'),
      ),
    ).toBe('prisma')
    expect(relationMode(prismaBlocks('datasource db {\n  provider = "mysql"\n}'))).toBe(
      'foreignKeys',
    )
    expect(relationMode([])).toBe('foreignKeys')
  })
})

describe('viewNames', () => {
  it('is the names of the views alone', () => {
    expect(
      viewNames(prismaBlocks('model Post {\n  id Int @id\n}\nview Report {\n  id Int @id\n}')),
    ).toStrictEqual(new Set(['Report']))
  })
})
