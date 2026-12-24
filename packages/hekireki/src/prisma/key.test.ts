import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { primaryKeyFields, rowKey, uniqueSets } from './key.js'

/** The entry of that name, which the fixture has. */
function named<T extends { readonly name: string }>(items: readonly T[], name: string): T {
  const item = items.find((entry) => entry.name === name)
  if (item === undefined) throw new Error(`fixture: no ${name}`)
  return item
}

describe('the keys of a model', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model WithId {
  code String @unique
  id   Int    @id
}
model WithCompositeId {
  a Int
  b Int
  @@id([a, b])
}
model WithUnique {
  nickname String? @unique
  token    String  @unique
  email    String  @unique
}
model WithCompoundUnique {
  identifier String
  token      String
  @@unique([identifier, token])
}
model WithEveryKey {
  id       Int     @id
  slug     String  @unique
  line     Int?
  document Int
  @@unique([document, line])
  @@unique([slug], map: "slug_again")
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const models = result.datamodel.models

  it.each([
    ['WithId', ['id']],
    ['WithCompositeId', ['a', 'b']],
    ['WithUnique', ['token']],
    ['WithCompoundUnique', ['identifier', 'token']],
  ])('primaryKeyFields of %s: %j', (name, expected) => {
    expect(primaryKeyFields(named(models, name))).toStrictEqual(expected)
  })

  // A `@unique` of one field is no row key: only the `@id`, the `@@id` and an `@@unique` are.
  it.each([
    ['WithId', ['id']],
    ['WithCompositeId', ['a', 'b']],
    ['WithUnique', []],
    ['WithCompoundUnique', ['identifier', 'token']],
  ])('rowKey of %s: %j', (name, expected) => {
    expect(rowKey(named(models, name)).map((field) => field.name)).toStrictEqual(expected)
  })

  it.each([
    ['WithId', [['code'], ['id']]],
    ['WithCompositeId', [['a', 'b']]],
    ['WithUnique', [['nickname'], ['token'], ['email']]],
    // `slug` has an `@unique` and an `@@unique`, which are one key.
    ['WithEveryKey', [['id'], ['slug'], ['document', 'line']]],
  ])('uniqueSets of %s: %j', (name, expected) => {
    expect(uniqueSets(named(models, name))).toStrictEqual(expected)
  })
})
