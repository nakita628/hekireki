import type { GeneratorOptions } from '@prisma/generator-helper'

import type { Dialect } from '../../types/index.js'

// The datasource's provider, as it bears on the code written for it.

/** The databases SQL is written for; Prisma has two more, SQL Server and MongoDB. */
export type SqlProvider = 'postgresql' | 'cockroachdb' | 'mysql' | 'sqlite'

/** The provider of the schema's datasource, which the code is written for; undefined for a schema without one. */
export function activeProvider(options: Pick<GeneratorOptions, 'datasources'>) {
  return options.datasources[0]?.activeProvider
}

/** Whether the database is PostgreSQL or CockroachDB, which takes PostgreSQL's types, arrays and drivers. */
export function isPostgresFamily(
  provider: string | null | undefined,
): provider is 'postgresql' | 'cockroachdb' {
  return provider === 'postgresql' || provider === 'cockroachdb'
}

/** Whether the provider is a database SQL is written for. */
export function isSqlProvider(provider: string | null | undefined): provider is SqlProvider {
  return isPostgresFamily(provider) || provider === 'mysql' || provider === 'sqlite'
}

/** The dialect a database's SQL and column types are in: PostgreSQL's for CockroachDB, else its own. */
export function dialectOf(provider: SqlProvider): Dialect {
  return provider === 'cockroachdb' ? 'postgresql' : provider
}

/**
 * The dialect of any provider a schema may declare, `postgres` being Prisma's other name for
 * `postgresql`; null for a database no SQL is written for, and for a schema without a datasource.
 */
export function dialectOrNull(provider: string | null | undefined) {
  const known = provider === 'postgres' ? 'postgresql' : provider
  return isSqlProvider(known) ? dialectOf(known) : null
}
