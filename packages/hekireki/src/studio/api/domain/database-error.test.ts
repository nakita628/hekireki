import { describe, expect, it } from 'vite-plus/test'

import { makeDatabaseErrorMessage } from './database-error.js'

describe('makeDatabaseErrorMessage', () => {
  it('tells the user to migrate when a table is missing', () => {
    expect(makeDatabaseErrorMessage({ message: "Table 'studio.posts' doesn't exist" })).toBe(
      "Table 'studio.posts' doesn't exist — the database has not been migrated to this schema; run `prisma db push` (or `prisma migrate dev`) with the same DATABASE_URL, then reload.",
    )
    expect(makeDatabaseErrorMessage({ message: 'relation "posts" does not exist' })).toBe(
      'relation "posts" does not exist — the database has not been migrated to this schema; run `prisma db push` (or `prisma migrate dev`) with the same DATABASE_URL, then reload.',
    )
    expect(makeDatabaseErrorMessage({ message: 'no such table: posts' })).toBe(
      'no such table: posts — the database has not been migrated to this schema; run `prisma db push` (or `prisma migrate dev`) with the same DATABASE_URL, then reload.',
    )
  })

  it('tells the user to fill a required column', () => {
    expect(
      makeDatabaseErrorMessage({ message: "Field 'interests' doesn't have a default value" }),
    ).toBe(
      "Field 'interests' doesn't have a default value — the column is required and has no default; fill the field in, or give it a @default in the schema.",
    )
    expect(makeDatabaseErrorMessage({ message: 'NOT NULL constraint failed: users.email' })).toBe(
      'NOT NULL constraint failed: users.email — the column is required and has no default; fill the field in, or give it a @default in the schema.',
    )
  })

  it('leaves other messages alone', () => {
    expect(makeDatabaseErrorMessage({ message: 'syntax error at or near "FROM"' })).toBe(
      'syntax error at or near "FROM"',
    )
  })
})
