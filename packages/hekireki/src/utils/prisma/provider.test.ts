import { describe, expect, it } from 'vite-plus/test'

import {
  activeProvider,
  dialectOf,
  dialectOrNull,
  isPostgresFamily,
  isSqlProvider,
} from './provider.js'

describe('activeProvider', () => {
  it('is the provider of the one datasource', () => {
    expect(
      activeProvider({
        datasources: [
          {
            name: 'db',
            provider: 'mysql',
            activeProvider: 'mysql',
            schemas: [],
            sourceFilePath: 'schema.prisma',
          },
        ],
      }),
    ).toBe('mysql')
  })

  it('is undefined for a schema without a datasource', () => {
    expect(activeProvider({ datasources: [] })).toBeUndefined()
  })
})

describe('dialectOf', () => {
  it("is PostgreSQL's for CockroachDB, and any other database's own", () => {
    expect(dialectOf('cockroachdb')).toBe('postgresql')
    expect(dialectOf('postgresql')).toBe('postgresql')
    expect(dialectOf('mysql')).toBe('mysql')
    expect(dialectOf('sqlite')).toBe('sqlite')
  })
})

describe('dialectOrNull', () => {
  // A schema may declare `postgres`; what Prisma hands a generator is always `postgresql`.
  it("takes Prisma's other name for PostgreSQL", () => {
    expect(dialectOrNull('postgres')).toBe('postgresql')
  })
})

describe('which databases a provider is one of', () => {
  it.each([
    ['postgresql', { postgres: true, sql: true, dialect: 'postgresql' }],
    ['cockroachdb', { postgres: true, sql: true, dialect: 'postgresql' }],
    ['mysql', { postgres: false, sql: true, dialect: 'mysql' }],
    ['sqlite', { postgres: false, sql: true, dialect: 'sqlite' }],
    ['sqlserver', { postgres: false, sql: false, dialect: null }],
    ['mongodb', { postgres: false, sql: false, dialect: null }],
    [null, { postgres: false, sql: false, dialect: null }],
    [undefined, { postgres: false, sql: false, dialect: null }],
  ])('%s: %j', (provider, expected) => {
    expect({
      postgres: isPostgresFamily(provider),
      sql: isSqlProvider(provider),
      dialect: dialectOrNull(provider),
    }).toStrictEqual(expected)
  })
})
