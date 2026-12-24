import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  hasNativeType,
  isBitBoolean,
  isMoney,
  isPlainJson,
  lengthArg,
  nativeArgs,
} from './native-type.js'

describe('the native type of a PostgreSQL field', () => {
  const parsed = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model Item {
  id     Int       @id
  title  String    @db.VarChar(80)
  size   Decimal   @db.Decimal(10, 2)
  price  Decimal   @db.Money
  prices Decimal[] @db.Money
  raw    Json      @db.Json
  raws   Json[]    @db.Json
  doc    Json
}
`,
      ],
    ],
  })
  if ('type' in parsed) throw new Error(parsed.error.message)
  const fields = parsed.datamodel.models.flatMap((model) => model.fields)

  it('is there for a field with an @db.', () => {
    expect(
      fields.filter((field) => hasNativeType(field)).map((field) => field.nativeType[0]),
    ).toStrictEqual(['VarChar', 'Decimal', 'Money', 'Money', 'Json', 'Json'])
  })

  it('has the arguments the schema writes, none for a type without any', () => {
    expect(fields.map((field) => [field.name, nativeArgs(field)])).toStrictEqual([
      ['id', []],
      ['title', ['80']],
      ['size', ['10', '2']],
      ['price', []],
      ['prices', []],
      ['raw', []],
      ['raws', []],
      ['doc', []],
    ])
  })

  it('is money for one amount, not for a list, and only on PostgreSQL', () => {
    expect(
      fields.filter((field) => isMoney(field, 'postgresql')).map((field) => field.name),
    ).toStrictEqual(['price'])
    expect(fields.filter((field) => isMoney(field, 'cockroachdb'))).toStrictEqual([])
  })

  it('is plain json for a value and for a list, and only on PostgreSQL', () => {
    expect(
      fields.filter((field) => isPlainJson(field, 'postgresql')).map((field) => field.name),
    ).toStrictEqual(['raw', 'raws'])
    expect(fields.filter((field) => isPlainJson(field, 'mysql'))).toStrictEqual([])
  })
})

describe('isBitBoolean', () => {
  const parsed = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "mysql"
}
model Flags {
  id    Int     @id
  bit   Boolean @db.Bit(1)
  plain Boolean
  mask  Bytes   @db.Bit(8)
}
`,
      ],
    ],
  })
  if ('type' in parsed) throw new Error(parsed.error.message)
  const fields = parsed.datamodel.models.flatMap((model) => model.fields)

  it('is a Boolean in a BIT column, and not the Bytes one can hold', () => {
    expect(
      fields.filter((field) => isBitBoolean(field, 'mysql')).map((field) => field.name),
    ).toStrictEqual(['bit'])
    expect(fields.filter((field) => isBitBoolean(field, 'postgresql'))).toStrictEqual([])
  })
})

describe('lengthArg', () => {
  it.each([
    [['255'], '255'],
    [['10', '2'], '10'],
    [['Max'], null],
    [[], null],
  ])('%j: %j', (args, expected) => {
    expect(lengthArg(args)).toBe(expected)
  })
})
