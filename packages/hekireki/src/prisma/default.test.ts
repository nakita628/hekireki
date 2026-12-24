import type { DMMF } from '@prisma/generator-helper'
import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  cuidDefaultVersion,
  dbGeneratedExpression,
  defaultFunction,
  isAutoincrement,
  isFunctionDefault,
  isNowDefault,
  isSequenceDefault,
  isUlidDefault,
  nanoidDefault,
  takesWriteTime,
  uuidDefaultVersion,
} from './default.js'

function fieldWith(type: string, def: DMMF.Field['default']): DMMF.Field {
  return {
    name: 'value',
    kind: 'scalar',
    type,
    isList: false,
    isRequired: true,
    isUnique: false,
    isId: false,
    isReadOnly: false,
    isGenerated: false,
    isUpdatedAt: false,
    hasDefaultValue: def !== undefined,
    ...(def === undefined ? {} : { default: def }),
  }
}

// DMMF carries a default as a function call (`{ name, args }`), a list, or a plain value.
describe('isFunctionDefault', () => {
  it.each([
    [{ name: 'now', args: [] }, true],
    [['a', 'b'], false],
    ['text', false],
    [3, false],
    [undefined, false],
  ])('%j: %s', (def, expected) => {
    expect(isFunctionDefault(def)).toBe(expected)
  })
})

describe('the functions of a schema', () => {
  const parsed = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}

model Defaults {
  id    String   @id @default(cuid(2))
  n     String   @default(nanoid(12))
  u     String   @default(uuid())
  l     String   @default(ulid())
  seq   Int      @default(autoincrement())
  at    DateTime @default(now())
  text  String   @default("hello")
  flag  Boolean  @default(true)
  count Int      @default(0)
  gen   DateTime @default(dbgenerated("now()"))
  up    DateTime @updatedAt
}
`,
      ],
    ],
  })
  if ('type' in parsed) throw new Error(parsed.error.message)
  const fields = parsed.datamodel.models.flatMap((model) => model.fields)

  it('are read with their arguments, null for a literal and for no default', () => {
    expect(
      Object.fromEntries(fields.map((field) => [field.name, defaultFunction(field)])),
    ).toStrictEqual({
      id: { name: 'cuid', args: [2] },
      n: { name: 'nanoid', args: [12] },
      u: { name: 'uuid', args: [4] },
      l: { name: 'ulid', args: [] },
      seq: { name: 'autoincrement', args: [] },
      at: { name: 'now', args: [] },
      text: null,
      flag: null,
      count: null,
      gen: { name: 'dbgenerated', args: ['now()'] },
      up: null,
    })
  })

  // The database writes a `dbgenerated("now()")`, not Prisma Client.
  it('take the time of the write for now() and @updatedAt', () => {
    expect(fields.filter((field) => takesWriteTime(field)).map((f) => f.name)).toStrictEqual([
      'at',
      'up',
    ])
  })
})

describe('dbGeneratedExpression', () => {
  it.each([
    [{ name: 'dbgenerated', args: ['gen_random_uuid()'] }, 'gen_random_uuid()'],
    [{ name: 'dbgenerated', args: [] }, null],
    [{ name: 'now', args: [] }, null],
    ['gen_random_uuid()', null],
    [undefined, null],
  ])('%j: %j', (def, expected) => {
    expect(dbGeneratedExpression(fieldWith('String', def))).toBe(expected)
  })
})

describe('what a default asks for', () => {
  const none = {
    autoincrement: false,
    sequence: false,
    now: false,
    uuid: null,
    ulid: false,
    cuid: null,
    nanoid: null,
  }
  it.each([
    ['Int', { name: 'autoincrement', args: [] }, { ...none, autoincrement: true }],
    ['Int', { name: 'sequence', args: [] }, { ...none, sequence: true }],
    ['DateTime', { name: 'now', args: [] }, { ...none, now: true }],
    // `now()` is only the time of the insert on a DateTime.
    ['String', { name: 'now', args: [] }, none],
    ['String', { name: 'uuid', args: [] }, { ...none, uuid: 4 }],
    ['String', { name: 'uuid', args: [4] }, { ...none, uuid: 4 }],
    ['String', { name: 'uuid', args: [7] }, { ...none, uuid: 7 }],
    ['String', { name: 'ulid', args: [] }, { ...none, ulid: true }],
    // DMMF carries `cuid()` as `cuid(1)`.
    ['String', { name: 'cuid', args: [] }, { ...none, cuid: 1 }],
    ['String', { name: 'cuid', args: [1] }, { ...none, cuid: 1 }],
    ['String', { name: 'cuid', args: [2] }, { ...none, cuid: 2 }],
    ['String', { name: 'nanoid', args: [] }, { ...none, nanoid: { length: null } }],
    ['String', { name: 'nanoid', args: [16] }, { ...none, nanoid: { length: 16 } }],
    ['String', 'text', none],
  ])('%s @default(%j)', (type, def, expected) => {
    const field = fieldWith(type, def)
    expect({
      autoincrement: isAutoincrement(field),
      sequence: isSequenceDefault(field),
      now: isNowDefault(field),
      uuid: uuidDefaultVersion(field),
      ulid: isUlidDefault(field),
      cuid: cuidDefaultVersion(field),
      nanoid: nanoidDefault(field),
    }).toStrictEqual(expected)
  })
})
