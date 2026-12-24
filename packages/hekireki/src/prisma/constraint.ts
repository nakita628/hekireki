// The names Prisma Migrate and the database give what a schema leaves unnamed: keys, indexes,
// constraints and the sequence of a serial column.

/** PostgreSQL's NAMEDATALEN - 1: the longest name, in bytes, that Prisma Migrate derives. */
const IDENTIFIER_LIMIT = 63

// The longest identifier each database keeps; the rest truncate at PostgreSQL's 63.
const IDENTIFIER_LIMITS: { readonly [provider: string]: number } = {
  sqlite: Infinity,
  mysql: 64,
  sqlserver: 128,
}

function utf8Length(value: string) {
  return new TextEncoder().encode(value).length
}

/**
 * A constraint or index name as Prisma Migrate derives it: when base and suffix together exceed
 * the database's identifier limit, the base is cut — at a character boundary, counting UTF-8 bytes
 * — to leave room for the suffix. Prisma counts bytes on MySQL (64) and SQL Server (128) too.
 *
 * @param base - The table name, joined with the column names where Prisma includes them.
 * @param suffix - `_pkey`, `_key`, `_idx`, `_fkey` and so on.
 * @param limit - The longest name in bytes, PostgreSQL's unless given.
 * @returns The name Prisma gives the constraint or index.
 */
export function prismaConstraintName(base: string, suffix: string, limit = IDENTIFIER_LIMIT) {
  const room = limit - utf8Length(suffix)
  if (utf8Length(base) <= room) return `${base}${suffix}`
  return `${utf8Prefix(base, room)}${suffix}`
}

// The longest prefix of the value, cut at a character boundary, that takes no more than `bytes`
// bytes of UTF-8, as PostgreSQL cuts a name.
function utf8Prefix(value: string, bytes: number) {
  const chars = [...value.matchAll(/./gsu)].map(([char]) => char)
  // Prefix lengths only grow, so the characters that fit are a prefix of the name.
  return chars
    .filter((_, index) => utf8Length(chars.slice(0, index + 1).join('')) <= bytes)
    .join('')
}

/**
 * The name PostgreSQL gives the sequence of a serial column, `<table>_<column>_seq`. While the two
 * names take more than its 63 bytes, the longer one (the column's, when they are equal) loses a
 * byte; each is then cut at a character boundary, so a name of wide characters may come out
 * shorter.
 *
 * @remarks
 * PostgreSQL numbers a name that is already taken (`…_seq1`); this does not, as it sees one column
 * at a time. Only names cut to the same 63 bytes can meet.
 *
 * @param table - The table's name in the database.
 * @param column - The column's name in the database.
 * @returns The sequence `SERIAL` creates for the column.
 */
export function serialSequenceName(table: string, column: string) {
  const room = IDENTIFIER_LIMIT - utf8Length('__seq')
  const tableBytes = Math.min(
    utf8Length(table),
    Math.max(Math.ceil(room / 2), room - utf8Length(column)),
  )
  return `${utf8Prefix(table, tableBytes)}_${utf8Prefix(column, room - tableBytes)}_seq`
}

/**
 * The name Prisma Migrate gives a key, index or constraint the schema does not name: the table,
 * the columns and a suffix, the first two cut to the database's longest identifier (63 on
 * PostgreSQL, 64 on MySQL, 128 on SQL Server).
 *
 * @example
 * ```sql
 * -- @@unique([s, i]) on Scalar; a foreign key on refs.comp_a, comp_b
 * CREATE UNIQUE INDEX "Scalar_s_i_key" ON "Scalar"("s", "i");
 * CONSTRAINT "refs_comp_a_comp_b_fkey" FOREIGN KEY ("comp_a", "comp_b") ...
 * ```
 */
export function constraintName(
  table: string,
  columns: readonly string[],
  suffix: string,
  provider: string,
) {
  // Cut at a character boundary, counting UTF-8 bytes as Prisma Migrate does (PostgreSQL's limit
  // is in bytes): a name of Japanese or other wide characters is cut where the database cuts it.
  return prismaConstraintName(
    [table, ...columns].join('_'),
    `_${suffix}`,
    IDENTIFIER_LIMITS[provider] ?? IDENTIFIER_LIMIT,
  )
}
