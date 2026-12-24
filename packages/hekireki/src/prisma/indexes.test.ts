import { getDMMF } from '@prisma/get-dmmf'
import { describe, expect, it } from 'vite-plus/test'

import {
  entityKey,
  indexName,
  indexPrefix,
  isSameFieldSet,
  modelIndexes,
  operatorClassName,
  partialIndex,
} from './indexes.js'

describe('operatorClassName', () => {
  it.each([
    ['InetOps', 'inet_ops'],
    ['JsonbOps', 'jsonb_ops'],
    ['JsonbPathOps', 'jsonb_path_ops'],
    ['ArrayOps', 'array_ops'],
    ['TextOps', 'text_ops'],
    ['BitMinMaxOps', 'bit_minmax_ops'],
    ['VarBitMinMaxOps', 'varbit_minmax_ops'],
    ['BpcharBloomOps', 'bpchar_bloom_ops'],
    ['BpcharMinMaxOps', 'bpchar_minmax_ops'],
    ['ByteaBloomOps', 'bytea_bloom_ops'],
    ['ByteaMinMaxOps', 'bytea_minmax_ops'],
    ['DateBloomOps', 'date_bloom_ops'],
    ['DateMinMaxOps', 'date_minmax_ops'],
    ['DateMinMaxMultiOps', 'date_minmax_multi_ops'],
    ['Float4BloomOps', 'float4_bloom_ops'],
    ['Float4MinMaxOps', 'float4_minmax_ops'],
    ['Float4MinMaxMultiOps', 'float4_minmax_multi_ops'],
    ['Float8BloomOps', 'float8_bloom_ops'],
    ['Float8MinMaxOps', 'float8_minmax_ops'],
    ['Float8MinMaxMultiOps', 'float8_minmax_multi_ops'],
    ['InetInclusionOps', 'inet_inclusion_ops'],
    ['InetBloomOps', 'inet_bloom_ops'],
    ['InetMinMaxOps', 'inet_minmax_ops'],
    ['InetMinMaxMultiOps', 'inet_minmax_multi_ops'],
    ['Int2BloomOps', 'int2_bloom_ops'],
    ['Int2MinMaxOps', 'int2_minmax_ops'],
    ['Int2MinMaxMultiOps', 'int2_minmax_multi_ops'],
    ['Int4BloomOps', 'int4_bloom_ops'],
    ['Int4MinMaxOps', 'int4_minmax_ops'],
    ['Int4MinMaxMultiOps', 'int4_minmax_multi_ops'],
    ['Int8BloomOps', 'int8_bloom_ops'],
    ['Int8MinMaxOps', 'int8_minmax_ops'],
    ['Int8MinMaxMultiOps', 'int8_minmax_multi_ops'],
    ['NumericBloomOps', 'numeric_bloom_ops'],
    ['NumericMinMaxOps', 'numeric_minmax_ops'],
    ['NumericMinMaxMultiOps', 'numeric_minmax_multi_ops'],
    ['OidBloomOps', 'oid_bloom_ops'],
    ['OidMinMaxOps', 'oid_minmax_ops'],
    ['OidMinMaxMultiOps', 'oid_minmax_multi_ops'],
    ['TextBloomOps', 'text_bloom_ops'],
    ['TextMinMaxOps', 'text_minmax_ops'],
    ['TimestampBloomOps', 'timestamp_bloom_ops'],
    ['TimestampMinMaxOps', 'timestamp_minmax_ops'],
    ['TimestampMinMaxMultiOps', 'timestamp_minmax_multi_ops'],
    ['TimestampTzBloomOps', 'timestamptz_bloom_ops'],
    ['TimestampTzMinMaxOps', 'timestamptz_minmax_ops'],
    ['TimestampTzMinMaxMultiOps', 'timestamptz_minmax_multi_ops'],
    ['TimeBloomOps', 'time_bloom_ops'],
    ['TimeMinMaxOps', 'time_minmax_ops'],
    ['TimeMinMaxMultiOps', 'time_minmax_multi_ops'],
    ['TimeTzBloomOps', 'timetz_bloom_ops'],
    ['TimeTzMinMaxOps', 'timetz_minmax_ops'],
    ['TimeTzMinMaxMultiOps', 'timetz_minmax_multi_ops'],
    ['UuidBloomOps', 'uuid_bloom_ops'],
    ['UuidMinMaxOps', 'uuid_minmax_ops'],
  ])('writes %s as %s', (name, sql) => {
    expect(operatorClassName(name, undefined)).toBe(sql)
  })

  it('reads BitMinMaxOps on a uuid column as the UuidMinMaxMultiOps DMMF misnames', () => {
    expect(operatorClassName('BitMinMaxOps', 'Uuid')).toBe('uuid_minmax_multi_ops')
    expect(operatorClassName('BitMinMaxOps', 'Bit')).toBe('bit_minmax_ops')
  })

  it('uses a raw("...") operator class as it is', () => {
    expect(operatorClassName('text_pattern_ops', undefined)).toBe('text_pattern_ops')
  })
})

describe('the indexes of a model', () => {
  const result = getDMMF({
    datamodel: [
      [
        'schema.prisma',
        `datasource db {
  provider = "postgresql"
}
model Account {
  id        Int     @id
  email     String  @unique
  tenant    String?
  createdAt DateTime @map("created_at")

  @@unique([tenant, email])
  @@index([createdAt, tenant], type: Brin)
  @@index([tenant], map: "by_tenant")
  @@map("accounts")
}
model Token {
  alias String? @unique
  value String  @unique
  kind  String

  @@unique([kind, value])
}
model Pair {
  a Int
  b Int

  @@id([b, a])
}
`,
      ],
    ],
  })
  if ('type' in result) throw new Error(result.error.message)
  const { models, indexes } = result.datamodel
  const [account, token, pair] = models
  if (account === undefined || token === undefined || pair === undefined) {
    throw new Error('fixture: no model')
  }

  it('are the ones DMMF gives for it', () => {
    expect(modelIndexes(account, indexes)).toStrictEqual(
      indexes.filter((index) => index.model === 'Account'),
    )
  })

  it('are made of its keys and unique criteria where DMMF has none', () => {
    expect(modelIndexes(account, [])).toStrictEqual([
      { type: 'id', fields: [{ name: 'id' }] },
      { type: 'unique', fields: [{ name: 'email' }] },
      { type: 'unique', fields: [{ name: 'tenant' }, { name: 'email' }] },
    ])
    expect(modelIndexes(pair, [])).toStrictEqual([
      { type: 'id', fields: [{ name: 'b' }, { name: 'a' }] },
    ])
  })

  // The names Prisma Migrate gives them.
  it('have the name map gives, or one of the table and its columns', () => {
    expect(modelIndexes(account, indexes).map((index) => indexName(account, index))).toStrictEqual([
      'accounts_pkey',
      'accounts_email_key',
      'accounts_created_at_tenant_idx',
      'by_tenant',
      'accounts_tenant_email_key',
    ])
  })

  it('track an entity by its key, or by the first unique criterion that is all required', () => {
    expect(
      models.map((model) => entityKey(model, modelIndexes(model, indexes))?.fields),
    ).toStrictEqual([[{ name: 'id' }], [{ name: 'value' }], [{ name: 'b' }, { name: 'a' }]])
    expect(entityKey(account, [])).toBeNull()
  })
})

describe('partialIndex', () => {
  it('is the index with its condition, and only what else it has', () => {
    expect(
      partialIndex({ type: 'normal', fields: [{ name: 'tenant' }], dbName: 'live' }, '(alive)'),
    ).toStrictEqual({
      type: 'normal',
      fields: [{ name: 'tenant' }],
      dbName: 'live',
      where: '(alive)',
    })
    expect(
      partialIndex({ type: 'normal', fields: [{ name: 'tenant' }], algorithm: 'Gin' }, '(alive)'),
    ).toStrictEqual({
      type: 'normal',
      fields: [{ name: 'tenant' }],
      algorithm: 'Gin',
      where: '(alive)',
    })
  })
})

describe('isSameFieldSet', () => {
  it.each([
    [['a', 'b'], ['b', 'a'], true],
    [['a'], ['a', 'b'], false],
    [['a', 'b'], ['a', 'c'], false],
    [[], [], true],
  ])('%j and %j: %s', (left, right, expected) => {
    expect(isSameFieldSet(left, right)).toBe(expected)
  })
})

describe('indexPrefix', () => {
  const model = {
    fields: [
      { name: 'plain', type: 'String', nativeType: null },
      { name: 'text', type: 'String', nativeType: ['Text', []] },
      { name: 'sized', type: 'String', nativeType: ['VarChar', ['50']] },
      { name: 'bytes', type: 'Bytes' },
    ],
  } as const

  it.each([
    // A column that is `varchar(191)` is indexed whole.
    [{ name: 'plain', length: 191 }, undefined],
    [{ name: 'plain', length: 100 }, 100],
    [{ name: 'text', length: 191 }, 191],
    [{ name: 'sized', length: 50 }, undefined],
    [{ name: 'sized', length: 20 }, 20],
    [{ name: 'bytes', length: 200 }, 200],
    [{ name: 'text' }, undefined],
  ])('%j: %s', (field, expected) => {
    expect(indexPrefix(model, field)).toBe(expected)
  })
})
