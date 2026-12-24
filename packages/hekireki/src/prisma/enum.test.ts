import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { enumMembers, enumsInUse, storedDefault, storedEnumValue } from './enum.js'

const parsed = getDMMF({
  datamodel: [
    [
      'schema.prisma',
      `datasource db {
  provider = "postgresql"
}
enum Role {
  ADMIN @map("admin")
  USER
}
enum Unused {
  A
}
model Account {
  id    Int    @id @default(3)
  role  Role   @default(ADMIN)
  other Role   @default(USER)
  roles Role[] @default([ADMIN])
  text  String @default("ADMIN")
  none  Role?
}
`,
    ],
  ],
})
if ('type' in parsed) throw new Error(parsed.error.message)
const { enums, models } = parsed.datamodel

describe('enumMembers', () => {
  it('names each member in the schema and in the database', () => {
    expect(enumMembers(enums, 'Role')).toStrictEqual([
      { name: 'ADMIN', dbName: 'admin' },
      { name: 'USER', dbName: 'USER' },
    ])
  })

  it('is null for a type that is no enum', () => {
    expect(enumMembers(enums, 'String')).toBeNull()
  })
})

describe('storedEnumValue', () => {
  const role = enums.find((declared) => declared.name === 'Role')

  it.each([
    ['ADMIN', 'admin'],
    ['USER', 'USER'],
    ['GUEST', 'GUEST'],
  ])('%s → %s', (member, stored) => {
    expect(storedEnumValue(role, member)).toBe(stored)
  })

  it('is the name of the member where the enum is not known', () => {
    expect(storedEnumValue(undefined, 'ADMIN')).toBe('ADMIN')
  })
})

describe('storedDefault', () => {
  it('maps the default of an enum, and leaves any other as it is', () => {
    const fields = models.flatMap((model) => model.fields)
    expect(fields.map((field) => [field.name, storedDefault(field, enums)])).toStrictEqual([
      ['id', 3],
      ['role', 'admin'],
      ['other', 'USER'],
      ['roles', ['ADMIN']],
      ['text', 'ADMIN'],
      ['none', undefined],
    ])
  })
})

describe('enumsInUse', () => {
  it('is the enums a field has, each once', () => {
    expect(enumsInUse(models)).toStrictEqual(new Set(['Role']))
  })
})
