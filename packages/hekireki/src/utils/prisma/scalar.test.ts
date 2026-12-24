import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import { isDateTime, isIntegerType } from './scalar.js'

describe('isIntegerType', () => {
  it.each([
    ['Int', true],
    ['BigInt', true],
    ['Float', false],
    ['Decimal', false],
    ['String', false],
  ])('%s: %s', (type, expected) => {
    expect(isIntegerType(type)).toBe(expected)
  })
})

describe('isDateTime', () => {
  const parsed = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model Event {
  id      Int       @id
  startAt DateTime
  endAt   DateTime?
  skipped DateTime[]
}
`,
      ],
    ],
  })
  if ('type' in parsed) throw new Error(parsed.error.message)
  const fields = parsed.datamodel.models.flatMap((model) => model.fields)

  it('is one DateTime, required or not, and no list of them', () => {
    expect(fields.map((field) => [field.name, isDateTime(field)])).toStrictEqual([
      ['id', false],
      ['startAt', true],
      ['endAt', true],
      ['skipped', false],
    ])
  })
})
