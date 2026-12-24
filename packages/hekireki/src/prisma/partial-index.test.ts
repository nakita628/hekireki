import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  ATTRIBUTE_TOKEN,
  attributeArguments,
  indexConditions,
  partialIndexWhere,
  withPlainUniques,
} from './partial-index.js'
import { prismaBlocks } from './schema-text.js'

describe('attributeArguments', () => {
  it('is the arguments by name, a positional one under the empty name', () => {
    const args = '[a, b(sort: Desc)], map: "a, b", where: { c: 1 }'
    const tokens = Array.from(args.matchAll(ATTRIBUTE_TOKEN), ([token]) => token)
    expect(attributeArguments(tokens)).toStrictEqual(
      new Map([
        ['', ['[', 'a', ',', 'b', '(', 'sort', ':', 'Desc', ')', ']']],
        ['map', ['"a, b"']],
        ['where', ['{', 'c', ':', '1', '}']],
      ]),
    )
  })
})

const source = `datasource db {
  provider = "postgresql"
}
generator client {
  provider        = "prisma-client"
  previewFeatures = ["partialIndexes"]
}
model Account {
  id      Int     @id
  email   String  @unique(where: raw("alive"))
  code    String  @unique
  handle  String? @map("user_handle")
  alive   Boolean

  @@index([handle], where: { alive: { not: true }, handle: { not: null } }, map: "handles")
  @@index([code, handle], where: { code: "it's", alive: true })
  @@index([alive])
  @@unique([code], where: { handle: null }, map: "code_live")
}
`
const parsed = getDMMF({ datamodel: [['schema.prisma', source]] })
if ('type' in parsed) throw new Error(parsed.error.message)
const { models, indexes } = parsed.datamodel
const [account] = models
if (account === undefined) throw new Error('fixture: no model')

describe('indexConditions', () => {
  it('reads the where of an index, of a unique criterion and of a field', () => {
    expect(indexConditions(prismaBlocks(source))).toStrictEqual([
      {
        model: 'Account',
        unique: true,
        fields: ['email'],
        dbName: undefined,
        condition: { kind: 'raw', sql: 'alive' },
      },
      {
        model: 'Account',
        unique: false,
        fields: ['handle'],
        dbName: 'handles',
        condition: {
          kind: 'fields',
          terms: [
            { field: 'alive', not: true, value: 'true' },
            { field: 'handle', not: true, value: 'null' },
          ],
        },
      },
      {
        model: 'Account',
        unique: false,
        fields: ['code', 'handle'],
        dbName: undefined,
        condition: {
          kind: 'fields',
          terms: [
            { field: 'code', not: false, value: `"it's"` },
            { field: 'alive', not: false, value: 'true' },
          ],
        },
      },
      {
        model: 'Account',
        unique: true,
        fields: ['code'],
        dbName: 'code_live',
        condition: {
          kind: 'fields',
          terms: [{ field: 'handle', not: false, value: 'null' }],
        },
      },
    ])
  })
})

describe('partialIndexWhere', () => {
  it.each([
    [
      'postgresql',
      [
        undefined,
        '(alive)',
        undefined,
        '("alive" != true AND "user_handle" IS NOT NULL)',
        `("code" = 'it''s' AND "alive" = true)`,
        undefined,
        '("user_handle" IS NULL)',
      ],
    ],
    // SQL Server has no boolean literal, and quotes a name in brackets.
    [
      'sqlserver',
      [
        undefined,
        '(alive)',
        undefined,
        '([alive] != 1 AND [user_handle] IS NOT NULL)',
        "([code] = 'it''s' AND [alive] = 1)",
        undefined,
        '([user_handle] IS NULL)',
      ],
    ],
  ])('is the condition of each index as %s reads it', (provider, expected) => {
    const where = partialIndexWhere(prismaBlocks(source), provider)
    expect(indexes.map((index) => where(account, index))).toStrictEqual(expected)
  })
})

describe('withPlainUniques', () => {
  const uniqueFields = (list: typeof models) =>
    list.flatMap((model) => model.fields.filter((f) => f.isUnique).map((f) => f.name))

  // DMMF leaves `isUnique` off `code` too, for the partial index beside its `@unique`.
  it('marks the field that is unique in every row, and not the one that is in some', () => {
    expect(uniqueFields(models)).toStrictEqual([])
    expect(
      uniqueFields(
        withPlainUniques(models, indexes, partialIndexWhere(prismaBlocks(source), 'postgresql')),
      ),
    ).toStrictEqual(['code'])
  })
})
