import { describe, expect, it } from 'vite-plus/test'

import { constraintName, prismaConstraintName, serialSequenceName } from './constraint.js'

// Every expected name is the one Prisma Migrate writes for the same table and columns.
describe('prismaConstraintName', () => {
  const table58 = `T${'a'.repeat(57)}`
  const table59 = `T${'a'.repeat(58)}`

  it('keeps a name that fits in 63 bytes', () => {
    expect(prismaConstraintName(table58, '_pkey')).toBe(`${table58}_pkey`)
  })

  it('cuts the base so that base and suffix fit', () => {
    expect(prismaConstraintName(table59, '_pkey')).toBe(`${table58}_pkey`)
    expect(prismaConstraintName(`${table58}_c`, '_key')).toBe(`${table58}__key`)
    expect(prismaConstraintName(`${table59}_c`, '_key')).toBe(`${table59}_key`)
  })

  it('counts UTF-8 bytes and cuts at a character boundary', () => {
    expect(prismaConstraintName('日本語のテーブル名前日本語のテーブル', '_pkey')).toBe(
      '日本語のテーブル名前日本語のテーブル_pkey',
    )
    expect(
      prismaConstraintName(
        '日本語のテーブル名前日本語のテーブル_名前名前名前名前名前名前名前名前',
        '_key',
      ),
    ).toBe('日本語のテーブル名前日本語のテーブル_名_key')
  })
})

// Every expected name is the one PostgreSQL 16 gave the sequence of a serial column of the table.
describe('serialSequenceName', () => {
  it('keeps names that fit in 63 bytes', () => {
    expect(serialSequenceName('Counter', 'metric_id')).toBe('Counter_metric_id_seq')
  })

  it('shortens the longer of the two names until the sequence fits', () => {
    expect(
      serialSequenceName(
        'TableNameThatIsQuiteLongForTheSequenceToFit1234',
        'column_name_that_is_also_long_for_it_abc',
      ),
    ).toBe('TableNameThatIsQuiteLongForTh_column_name_that_is_also_long_seq')
  })

  it('counts UTF-8 bytes and cuts at a character boundary', () => {
    expect(serialSequenceName('カウンター'.repeat(4), 'metric_id')).toBe(
      'カウンターカウンターカウンターカ_metric_id_seq',
    )
    expect(serialSequenceName('テーブル'.repeat(5), '列名'.repeat(10))).toBe(
      'テーブルテーブルテ_列名列名列名列名列_seq',
    )
  })
})

// PostgreSQL's limit of 63 is in bytes, and Prisma Migrate cuts a name at a character boundary
// counting UTF-8 bytes. (#316)
describe('constraintName', () => {
  it('cuts a name of wide characters by UTF-8 bytes, at a character boundary', () => {
    // 22 characters of 3 bytes each: 66 bytes, under 63 characters but over 63 bytes.
    const table = '日'.repeat(22)
    const name = constraintName(table, [], 'pkey', 'postgresql')
    expect(name).toBe(`${'日'.repeat(19)}_pkey`)
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(63)
  })

  it('keeps an ASCII name cut as before', () => {
    expect(constraintName('t'.repeat(70), [], 'idx', 'postgresql')).toBe(`${'t'.repeat(59)}_idx`)
    expect(constraintName('t'.repeat(70), ['c'], 'idx', 'sqlite')).toBe(`${'t'.repeat(70)}_c_idx`)
  })
})
