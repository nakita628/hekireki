import type { DMMF } from '@prisma/generator-helper'

import { fieldColumn, tableName } from './model.js'

// What a Prisma schema means on PostgreSQL, whichever language the model is written in: the names
// Prisma Migrate gives tables, constraints and indexes, the keys and join tables it creates, and
// how it writes a default into the DEFAULT clause.

/** PostgreSQL's NAMEDATALEN - 1: the longest name, in bytes, that Prisma Migrate derives. */
const IDENTIFIER_LIMIT = 63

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

export type IndexInfo = {
  readonly type: DMMF.IndexType
  readonly fields: readonly DMMF.IndexField[]
  readonly dbName?: string
  readonly algorithm?: string
}

export function modelIndexes(
  model: DMMF.Model,
  indexes: readonly DMMF.Index[],
): readonly IndexInfo[] {
  const own = indexes.filter((index) => index.model === model.name)
  if (own.length > 0) return own
  // A DMMF without `indexes` still carries the keys and the unique criteria on the model itself.
  const primaryKey =
    model.primaryKey?.fields ?? model.fields.filter((f) => f.isId).map((f) => f.name)
  return [
    ...(primaryKey.length > 0
      ? [{ type: 'id' as const, fields: primaryKey.map((name) => ({ name })) }]
      : []),
    ...model.fields
      .filter((f) => f.isUnique)
      .map((f) => ({ type: 'unique' as const, fields: [{ name: f.name }] })),
    ...model.uniqueFields.map((fields) => ({
      type: 'unique' as const,
      fields: fields.map((name) => ({ name })),
    })),
  ]
}

export function isSameFieldSet(left: readonly string[], right: readonly string[]) {
  const rightNames = new Set(right)
  return left.length === right.length && left.every((name) => rightNames.has(name))
}

export function fieldNames(index: IndexInfo) {
  return index.fields.map((f) => f.name)
}

// The key an entity is tracked by: the primary key or, for a model Prisma identifies by a unique
// criterion alone, the first unique criterion whose fields are all required.
export function entityKey(model: DMMF.Model, indexes: readonly IndexInfo[]) {
  const required = new Set(model.fields.filter((f) => f.isRequired).map((f) => f.name))
  return (
    indexes.find((index) => index.type === 'id') ??
    indexes.find(
      (index) => index.type === 'unique' && index.fields.every((f) => required.has(f.name)),
    ) ??
    null
  )
}

export function indexName(model: DMMF.Model, index: IndexInfo) {
  if (index.dbName !== undefined && index.dbName !== '') return index.dbName
  const table = tableName(model)
  if (index.type === 'id') return prismaConstraintName(table, '_pkey')
  const columns = index.fields.map((f) => fieldColumn(model, f.name))
  return prismaConstraintName(
    [table, ...columns].join('_'),
    index.type === 'unique' ? '_key' : '_idx',
  )
}

/**
 * Reads an RFC 3339 timestamp as it may stand in `@default("...")`.
 *
 * @param value - The default as DMMF carries it.
 * @returns Its fields, the fraction as microseconds, or null when it is not a calendar timestamp.
 */
export function parseDateTimeDefault(value: string) {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:(Z)|([+-])(\d{2}):?(\d{2}))$/iu.exec(
      value,
    )
  if (match === null) return null
  const [, year, month, day, hour, minute, second, fraction, zulu, sign, offsetHour, offsetMinute] =
    match
  const parsed = {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour),
    minute: Number(minute),
    second: Number(second),
    microsecond: roundToMicroseconds(fraction ?? ''),
    offsetMinutes:
      zulu === undefined
        ? (sign === '-' ? -1 : 1) * (Number(offsetHour) * 60 + Number(offsetMinute))
        : 0,
  }
  // Date.UTC rolls an out-of-range field over into the next; a timestamp that does not come back
  // unchanged — a 30th of February, a 25th hour — is not a calendar timestamp.
  const date = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day, parsed.hour, parsed.minute, parsed.second),
  )
  const isCalendar =
    parsed.year >= 1 &&
    date.getUTCFullYear() === parsed.year &&
    date.getUTCMonth() === parsed.month - 1 &&
    date.getUTCDate() === parsed.day &&
    date.getUTCHours() === parsed.hour &&
    date.getUTCMinutes() === parsed.minute &&
    date.getUTCSeconds() === parsed.second
  return isCalendar ? parsed : null
}

// PostgreSQL reads a fractional second to the microsecond, rounding half to even. Rounding that to
// the column's precision happens in the database, for the literal and for what a client sends alike,
// so this is the one step to reproduce.
function roundToMicroseconds(digits: string) {
  const padded = digits.padEnd(7, '0')
  const whole = Number(padded.slice(0, 6))
  const rest = padded.slice(6)
  const isHalf = /^50*$/u.test(rest)
  const isAboveHalf = !isHalf && rest.charAt(0) >= '5'
  return isAboveHalf || (isHalf && whole % 2 === 1) ? whole + 1 : whole
}

type Moment = Exclude<ReturnType<typeof parseDateTimeDefault>, null>

// The moment `offsetMinutes` away from the timestamp's own clock, carrying a fraction rounded up
// to a whole second into the seconds.
export function shift(moment: Moment, offsetMinutes: number) {
  const carry = moment.microsecond === 1_000_000 ? 1 : 0
  const date = new Date(
    Date.UTC(
      moment.year,
      moment.month - 1,
      moment.day,
      moment.hour,
      moment.minute,
      moment.second + carry,
    ) -
      offsetMinutes * 60_000,
  )
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    microsecond: moment.microsecond % 1_000_000,
  }
}

export function sqlString(value: string) {
  return `'${value.replaceAll("'", "''")}'`
}

// The fraction of a second, in milliseconds where that loses nothing, else in microseconds.
function secondFraction(microsecond: number) {
  if (microsecond === 0) return ''
  return microsecond % 1000 === 0 ? `.${pad(microsecond / 1000, 3)}` : `.${pad(microsecond, 6)}`
}

function pad(value: number, width = 2) {
  return String(value).padStart(width, '0')
}

// A timestamp default as Prisma Migrate writes it into the DEFAULT clause (chrono's
// `%Y-%m-%d %H:%M:%S%.f %:z`), which every PostgreSQL date and time type accepts — the ISO form
// with a `T` is not a valid `time`.
export function sqlTimestamp(value: string | number | boolean) {
  const parsed = typeof value === 'string' ? parseDateTimeDefault(value) : null
  if (parsed === null) return String(value)
  const clock = shift(parsed, 0)
  const fraction = secondFraction(clock.microsecond)
  const offset = Math.abs(parsed.offsetMinutes)
  const sign = parsed.offsetMinutes < 0 ? '-' : '+'
  return `${pad(clock.year, 4)}-${pad(clock.month)}-${pad(clock.day)} ${pad(clock.hour)}:${pad(clock.minute)}:${pad(clock.second)}${fraction} ${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
}

// A PostgreSQL array literal of the values; the column's type reads each element.
export function sqlArray(values: readonly string[]) {
  const elements = values.map(
    (value) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`,
  )
  return sqlString(`{${elements.join(',')}}`)
}

export const INDEX_METHODS: Readonly<Record<string, string>> = {
  Hash: 'hash',
  Gist: 'gist',
  Gin: 'gin',
  SpGist: 'spgist',
  Brin: 'brin',
}

/**
 * A PostgreSQL operator class as Prisma Migrate writes it: `JsonbPathOps` is `jsonb_path_ops`,
 * `Int4MinMaxMultiOps` is `int4_minmax_multi_ops`, and one given with `raw("...")` is used as it is.
 *
 * @param operatorClass - The operator class as DMMF carries it.
 * @param nativeType - The native type of the indexed field.
 * @returns The operator class's name in PostgreSQL.
 */
export function operatorClassName(operatorClass: string, nativeType: string | undefined) {
  if (!/^[A-Z][\dA-Za-z]*Ops$/u.test(operatorClass)) return operatorClass
  // DMMF names UuidMinMaxMultiOps "BitMinMaxOps" (Prisma's Display impl has the two swapped); Prisma
  // allows BitMinMaxOps on bit columns only, so on a uuid column it can only be the former.
  if (operatorClass === 'BitMinMaxOps' && nativeType === 'Uuid') return 'uuid_minmax_multi_ops'
  return operatorClass
    .replace('MinMax', 'Minmax')
    .replace('VarBit', 'Varbit')
    .replace('TimestampTz', 'Timestamptz')
    .replace('TimeTz', 'Timetz')
    .replaceAll(/([\da-z])([A-Z])/gu, '$1_$2')
    .toLowerCase()
}
