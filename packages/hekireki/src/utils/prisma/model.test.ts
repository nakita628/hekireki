import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  dbNameOf,
  fieldColumn,
  fieldColumns,
  fieldNamesOf,
  idFieldOf,
  isScalarField,
  relationFieldsOf,
  scalarFieldsOf,
  someField,
} from './model.js'

const parsed = getDMMF({
  datamodel: [
    [
      'schema.prisma',
      `datasource db {
  provider = "postgresql"
}
enum Role {
  ADMIN
  USER
}
model Account {
  id        Int      @id
  createdAt DateTime @map("created_at")
  role      Role
  posts     Post[]
  owner     Account? @relation("Owner", fields: [ownerId], references: [id])
  ownerId   Int?     @map("owner_id")
  owned     Account[] @relation("Owner")
}
model Post {
  slug      String
  accountId Int     @map("account_id")
  account   Account @relation(fields: [accountId], references: [id])

  @@id([slug, accountId])
}
`,
    ],
  ],
})
if ('type' in parsed) throw new Error(parsed.error.message)
const { models } = parsed.datamodel
const [account, post] = models
if (account === undefined || post === undefined) throw new Error('fixture: no model')

describe('dbNameOf', () => {
  it('is the name @map gives, or its own', () => {
    expect(dbNameOf({ name: 'createdAt', dbName: 'created_at' })).toBe('created_at')
    expect(dbNameOf({ name: 'email', dbName: null })).toBe('email')
    expect(dbNameOf({ name: 'email' })).toBe('email')
  })
})

describe('fieldNamesOf', () => {
  it('lists the names in order', () => {
    expect(fieldNamesOf(post)).toStrictEqual(['slug', 'accountId', 'account'])
  })
})

describe('fieldColumn', () => {
  it('is the column of the field, or the name itself where there is no such field', () => {
    expect(fieldColumn(account, 'createdAt')).toBe('created_at')
    expect(fieldColumn(account, 'role')).toBe('role')
    expect(fieldColumn(account, 'missing')).toBe('missing')
    expect(fieldColumn(undefined, 'createdAt')).toBe('createdAt')
  })
})

describe('fieldColumns', () => {
  it('is the columns in the order they are named', () => {
    expect(fieldColumns(account, ['ownerId', 'id', 'createdAt'])).toStrictEqual([
      'owner_id',
      'id',
      'created_at',
    ])
  })

  it('is none where no field is named', () => {
    expect(fieldColumns(account)).toStrictEqual([])
  })
})

describe('idFieldOf', () => {
  it('is the @id field, and undefined for a model with an @@id', () => {
    expect(idFieldOf(account)?.name).toBe('id')
    expect(idFieldOf(post)).toBeUndefined()
    expect(idFieldOf(undefined)).toBeUndefined()
  })
})

describe('someField', () => {
  it('looks through the fields of every model', () => {
    expect(someField(models, (field) => field.name === 'slug')).toBe(true)
    expect(someField(models, (field) => field.type === 'Json')).toBe(false)
    expect(someField([], () => true)).toBe(false)
  })
})

describe('isScalarField', () => {
  it.each([
    ['scalar', true],
    ['enum', true],
    ['object', false],
    ['unsupported', false],
  ])('%s: %s', (kind, expected) => {
    expect(isScalarField({ kind })).toBe(expected)
  })
})

describe('scalarFieldsOf and relationFieldsOf', () => {
  it('part the fields of a model, each in declaration order', () => {
    expect(scalarFieldsOf(account).map((field) => field.name)).toStrictEqual([
      'id',
      'createdAt',
      'role',
      'ownerId',
    ])
    expect(relationFieldsOf(account).map((field) => field.name)).toStrictEqual([
      'posts',
      'owner',
      'owned',
    ])
  })
})
