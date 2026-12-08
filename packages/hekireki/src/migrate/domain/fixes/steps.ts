import { qualifiedName, stringLiteral } from '../../../sql/index.js'
import type { makeConversions } from '../conversion.js'
import type { ModelFixes } from '../decisions.js'
import type { makeExpectedTables } from '../tables.js'
import { cascade, updated } from './effects.js'
import type { resolveMoves } from './moves.js'
import {
  anyOf,
  caseMap,
  describe,
  identityColumns,
  mappedValues,
  postgresType,
  valueSql,
} from './values.js'
import type { FixContext, FixedTable, FixState } from './versions.js'

/**
 * The values the new type refuses, enum values and NULLs of one column, before the migration.
 *
 * @example
 * ```sql
 * -- { nulls: 'unknown' } on User.name
 * --   the plan
 * UPDATE "User" SET "name" = 'unknown' WHERE "name" IS NULL
 * --   the check, as the next version of the table
 * "hk_fix_0" AS (SELECT "id", "email", COALESCE("name", 'unknown') AS "name", "role" FROM "public"."User")
 * --   the rows it changes
 * SELECT COUNT(*) AS "count" FROM "public"."User" WHERE "name" IS NULL
 *
 * -- { values: { EDITOR: 'VIEWER' } } on User.role
 * UPDATE "User" SET "role" = CASE "role" WHEN 'EDITOR' THEN 'VIEWER' ELSE "role" END WHERE "role" IN ('EDITOR')
 * ```
 */
export function columnStep(
  context: FixContext,
  state: FixState,
  entry: FixedTable,
  column: ExpectedColumn,
  fix: FieldFix,
  /** What the change of the column's type refuses or changes, from `makeConversions`. */
  conversions: ReturnType<typeof makeConversions>,
): FixState {
  const { dialect, keyOf, q, current, version } = context
  const { table, actual } = entry
  const key = keyOf(table)
  const from = current(state, key)
  const values = columnValues(dialect, q, actual, column, fix, conversions)
  const { refused, invalid, mapped, fill, expression } = values
  if (invalid === undefined && mapped.length === 0 && fill === null) return state
  // The condition of the rows the fix deletes, or null where it keeps them all.
  const removed = invalid === 'delete' && refused !== null ? refused : null
  const next = version(
    state,
    key,
    `SELECT ${actual.columns
      .map((c) => (c.name === column.column ? `${expression} AS ${q(c.name)}` : q(c.name)))
      .join(', ')} FROM ${from}${removed === null ? '' : ` WHERE (${removed}) IS NOT TRUE`}`,
  )
  const site: ColumnSite = {
    table,
    subject: `${table.model}.${column.field}`,
    base: qualifiedName(dialect, table),
    from,
    name: q(column.column),
    kept: removed === null ? '' : `(${removed}) IS NOT TRUE AND `,
  }
  const fixes = [
    ...invalidFix(q, site, values),
    ...mappedFix(q, site, values),
    ...nullsFix(q, site, values, fix),
  ]
  const withFixes = { ...next.state, fixes: [...next.state.fixes, ...fixes] }
  return followChangedRows(context, withFixes, key, actual, column, site, values, removed)
}

type ExpectedColumn = ReturnType<typeof makeExpectedTables>[number]['columns'][number]
type FieldFix = NonNullable<ModelFixes['fields']>[string]

/** Where a column's fixes run: the names their statements are written with. */
type ColumnSite = {
  readonly table: FixedTable['table']
  readonly subject: string
  /** The table as the plan writes it. */
  readonly base: string
  /** The table as the check reads it, after the fixes before this one. */
  readonly from: string
  readonly name: string
  /** What leaves out the rows the fix deletes, before a count's own condition. */
  readonly kept: string
}

type ColumnValues = ReturnType<typeof columnValues>

/**
 * A column's value as its fixes leave it, one stage at a time: the values the new type refuses
 * replaced, the stored enum values mapped, and the NULLs filled.
 */
function columnValues(
  dialect: FixContext['dialect'],
  q: FixContext['q'],
  actual: FixedTable['actual'],
  column: ExpectedColumn,
  fix: FieldFix,
  conversions: ReturnType<typeof makeConversions>,
) {
  const name = q(column.column)
  const blocking = conversions.filter(
    (c) => c.severity === 'blocking' && c.kind !== 'column-recreated' && c.condition !== null,
  )
  const refused = blocking.length === 0 ? null : anyOf(blocking.map((c) => c.condition ?? ''))
  const invalid = refused === null ? undefined : fix.invalid
  const bounded = blocking.find((c) => c.bounds !== null)?.bounds ?? null
  const length = blocking.find((c) => c.length !== null)?.length ?? null
  const replaced = replacementSql(dialect, column, name, invalid, bounded, length)
  const afterInvalid =
    replaced === null || refused === null
      ? name
      : `CASE WHEN ${refused} THEN ${replaced} ELSE ${name} END`
  const mapped = storedValuesMapped(dialect, actual, column, fix)
  const afterValues = mapped.length === 0 ? afterInvalid : caseMap(afterInvalid, mapped)
  const fill = fix.nulls === undefined ? null : valueSql(dialect, column, fix.nulls)
  const expression = fill === null ? afterValues : `COALESCE(${afterValues}, ${fill})`
  return { refused, invalid, replaced, afterInvalid, mapped, afterValues, fill, expression }
}

/** What a value the new type refuses becomes, or null where it is not replaced. */
function replacementSql(
  dialect: FixContext['dialect'],
  column: ExpectedColumn,
  name: string,
  invalid: FieldFix['invalid'],
  bounded: { readonly min: string; readonly max: string } | null,
  length: number | null,
) {
  if (invalid === undefined || invalid === 'delete') return null
  if (invalid === 'null') return 'NULL'
  if (invalid === 'clamp') {
    return bounded === null
      ? null
      : `CASE WHEN ${name} < ${bounded.min} THEN ${bounded.min} ELSE ${bounded.max} END`
  }
  if (invalid === 'truncate') {
    if (length === null) return null
    return dialect === 'sqlite' ? `SUBSTR(${name}, 1, ${length})` : `LEFT(${name}, ${length})`
  }
  return valueSql(dialect, column, invalid.set)
}

/**
 * The stored values and the members they become, written as the plain text they are. A member
 * the column's type does not have yet is mapped by the migration, in its cast.
 */
function storedValuesMapped(
  dialect: FixContext['dialect'],
  actual: FixedTable['actual'],
  column: ExpectedColumn,
  fix: FieldFix,
) {
  const existing = actual.columns.find((c) => c.name === column.column)?.enumValues ?? null
  const members = existing === null ? null : new Set(existing)
  const asText = { ...column, kind: 'scalar', type: 'String', isList: false }
  return mappedValues(column, fix.values)
    .filter((m) => members === null || dialect === 'sqlite' || members.has(m.to))
    .map((m) => ({ from: valueSql(dialect, asText, m.from), to: valueSql(dialect, asText, m.to) }))
}

const INVALID_ACTIONS = {
  null: 'values the new type refuses set to NULL',
  delete: 'rows whose value the new type refuses deleted',
  clamp: 'values out of range clamped to the range',
  truncate: 'values too long cut to the length',
}

/** The fix of the values the new type refuses: replaced, or their rows deleted. */
function invalidFix(q: FixContext['q'], site: ColumnSite, values: ColumnValues) {
  const { invalid, refused, replaced } = values
  if (invalid === undefined || refused === null) return []
  const { table, subject, base, from, name } = site
  // Each statement in two halves, so the plan can run it a batch of rows at a time.
  const head =
    invalid === 'delete'
      ? `DELETE FROM ${base}`
      : `UPDATE ${base} SET ${name} = ${replaced ?? name}`
  return [
    {
      model: table.model,
      table,
      subject,
      kind: 'invalid',
      inMigration: false,
      action:
        typeof invalid === 'string'
          ? INVALID_ACTIONS[invalid]
          : `values the new type refuses set to ${describe(invalid.set)}`,
      count: `SELECT COUNT(*) AS ${q('count')} FROM ${from} WHERE ${refused}`,
      statements: [`${head} WHERE ${refused}`],
      parts: { head, table: base, where: refused },
    },
  ]
}

/** The fix of the stored enum values mapped to the members they become. */
function mappedFix(q: FixContext['q'], site: ColumnSite, values: ColumnValues) {
  const { mapped, afterInvalid } = values
  if (mapped.length === 0) return []
  const { table, subject, base, from, name, kept } = site
  const head = `UPDATE ${base} SET ${name} = ${caseMap(name, mapped)}`
  const where = `${name} IN (${mapped.map((m) => m.from).join(', ')})`
  return [
    {
      model: table.model,
      table,
      subject,
      kind: 'values',
      inMigration: false,
      action: `values mapped: ${mapped.map((m) => `${m.from} → ${m.to}`).join(', ')}`.replaceAll(
        "'",
        '',
      ),
      count: `SELECT COUNT(*) AS ${q('count')} FROM ${from} WHERE ${kept}${afterInvalid} IN (${mapped.map((m) => m.from).join(', ')})`,
      statements: [`${head} WHERE ${where}`],
      parts: { head, table: base, where },
    },
  ]
}

/** The fix of the NULLs filled with a value. */
function nullsFix(q: FixContext['q'], site: ColumnSite, values: ColumnValues, fix: FieldFix) {
  const { fill, afterValues } = values
  if (fill === null) return []
  const { table, subject, base, from, name, kept } = site
  return [
    {
      model: table.model,
      table,
      subject,
      kind: 'nulls',
      inMigration: false,
      action: `NULLs set to ${describe(fix.nulls ?? null)}`,
      count: `SELECT COUNT(*) AS ${q('count')} FROM ${from} WHERE ${kept}${afterValues} IS NULL`,
      statements: [`UPDATE ${base} SET ${name} = ${fill} WHERE ${name} IS NULL`],
      parts: {
        head: `UPDATE ${base} SET ${name} = ${fill}`,
        table: base,
        where: `${name} IS NULL`,
      },
    },
  ]
}

/** What the database does to the rows pointing at the ones a column's fixes change or delete. */
function followChangedRows(
  context: FixContext,
  state: FixState,
  key: string,
  actual: FixedTable['actual'],
  column: ExpectedColumn,
  site: ColumnSite,
  values: ColumnValues,
  removed: string | null,
) {
  const { listOf } = context
  const { replaced, refused, mapped, afterInvalid } = values
  const columns = actual.columns.map((c) => c.name)
  const changedRows = [
    ...(replaced !== null && refused !== null ? [refused] : []),
    ...(mapped.length > 0 ? [`${afterInvalid} IN (${mapped.map((m) => m.from).join(', ')})`] : []),
  ]
  const afterUpdate =
    changedRows.length === 0
      ? state
      : updated(
          context,
          state,
          key,
          `SELECT ${listOf(columns)} FROM ${site.from} WHERE ${anyOf(changedRows)}`,
          [column.column],
          site.subject,
        )
  return removed === null
    ? afterUpdate
    : cascade(
        context,
        afterUpdate,
        key,
        `SELECT ${listOf(columns)} FROM ${site.from} WHERE ${removed}`,
        site.subject,
        [key],
      )
}

/**
 * The rows a duplicates fix removes or clears: every row of a group of equal keys but the one kept.
 *
 * @example
 * ```sql
 * SELECT "id", "email", ROW_NUMBER() OVER (PARTITION BY "email" ORDER BY "id" ASC) AS "hk_rank" FROM "User"
 * -- and the rows chosen from it: every one of a group but the first
 * "hk_rank" > 1 AND "email" IS NOT NULL
 * ```
 */
function ranked(
  q: FixContext['q'],
  from: string,
  columns: readonly string[],
  duplicate: FixedTable['resolved']['duplicates'][number],
  table: ReturnType<typeof makeExpectedTables>[number],
) {
  const direction = duplicate.fix.keep === 'first' ? 'ASC' : 'DESC'
  const ordered = new Set(duplicate.order)
  const order = [...duplicate.order, ...table.primaryKey.filter((c) => !ordered.has(c))]
    .map((c) => `${q(c)} ${direction}`)
    .join(', ')
  const rank = q('hk_rank')
  const partition = duplicate.key.map(q).join(', ')
  const chosen = `${rank} > 1 AND ${duplicate.key.map((c) => `${q(c)} IS NOT NULL`).join(' AND ')}`
  return {
    sql: `SELECT ${columns.join(', ')}, ROW_NUMBER() OVER (PARTITION BY ${partition} ORDER BY ${order}) AS ${rank} FROM ${from}`,
    chosen,
  }
}

/**
 * The duplicates under a unique key: one row of each group kept, the others deleted or their key
 * cleared. What the database then does to the rows pointing at them is followed by `cascade` or
 * `updated`.
 *
 * @example
 * ```sql
 * -- { duplicates: { keep: 'first', others: 'delete' } } on User.email
 * --   the plan
 * DELETE FROM "User" WHERE "id" IN (
 *   SELECT "id" FROM (
 *     SELECT "id", "email", ROW_NUMBER() OVER (PARTITION BY "email" ORDER BY "id" ASC) AS "hk_rank" FROM "User"
 *   ) AS "hk_ranked" WHERE "hk_rank" > 1 AND "email" IS NOT NULL
 * )
 * --   the check, as the next version of the table
 * "hk_fix_2" AS (
 *   SELECT "id", "email", "name", "role" FROM (...ranked...) AS "hk_ranked"
 *   WHERE ("hk_rank" > 1 AND "email" IS NOT NULL) IS NOT TRUE
 * )
 * -- others: 'null' keeps the rows and clears the key:
 * UPDATE "User" SET "code" = NULL WHERE "id" IN (...the same rows...)
 * ```
 */
export function duplicateStep(
  context: FixContext,
  state: FixState,
  entry: FixedTable,
  duplicate: FixedTable['resolved']['duplicates'][number],
): FixState {
  const { dialect, keyOf, q, current, version } = context
  const { table, actual } = entry
  const key = keyOf(table)
  const from = current(state, key)
  const columns = actual.columns.map((c) => q(c.name))
  const rows = ranked(q, from, columns, duplicate, table)
  const clear = duplicate.fix.others === 'null'
  const keyColumns = new Set(duplicate.key)
  const next = version(
    state,
    key,
    clear
      ? `SELECT ${actual.columns
          .map((c) =>
            keyColumns.has(c.name)
              ? `CASE WHEN ${rows.chosen} THEN NULL ELSE ${q(c.name)} END AS ${q(c.name)}`
              : q(c.name),
          )
          .join(', ')} FROM (${rows.sql}) AS ${q('hk_ranked')}`
      : `SELECT ${columns.join(', ')} FROM (${rows.sql}) AS ${q('hk_ranked')} WHERE (${rows.chosen}) IS NOT TRUE`,
  )
  const base = qualifiedName(dialect, table)
  // The rows are named by a key the table has now: the one being fixed cannot tell them apart,
  // and the migration may be adding or dropping the key the schema will have.
  const identity = identityColumns(actual, table.primaryKey, duplicate.key) ?? table.primaryKey
  // `"id"`, or `("a", "b")` for a composite key, as IN compares them.
  const keys =
    identity.length === 1 ? q(identity[0] ?? '') : `(${identity.map((c) => q(c)).join(', ')})`
  const identifying = new Set(identity)
  const inPlace = ranked(
    q,
    base,
    [
      ...identity.map((c) => q(c)),
      ...duplicate.key.filter((c) => !identifying.has(c)).map((c) => q(c)),
    ],
    duplicate,
    table,
  )
  const target = `${keys} IN (SELECT ${identity.map((c) => q(c)).join(', ')} FROM (${inPlace.sql}) AS ${q('hk_ranked')} WHERE ${inPlace.chosen})`
  const subject = `${table.model}.${duplicate.fields.join(', ')}`
  const head = clear
    ? `UPDATE ${base} SET ${duplicate.key.map((c) => `${q(c)} = NULL`).join(', ')}`
    : `DELETE FROM ${base}`
  const fix = {
    model: table.model,
    table,
    subject,
    kind: 'duplicates',
    inMigration: false,
    action: `duplicates: the ${duplicate.fix.keep} by ${duplicate.order.join(', ')} kept, the others ${clear ? 'set to NULL' : 'deleted'}`,
    count: `SELECT COUNT(*) AS ${q('count')} FROM (${rows.sql}) AS ${q('hk_ranked')} WHERE ${rows.chosen}`,
    statements: [`${head} WHERE ${target}`],
    parts: { head, table: base, where: target },
  }
  const withFix = { ...next.state, fixes: [...next.state.fixes, fix] }
  const chosenRows = `SELECT ${columns.join(', ')} FROM (${rows.sql}) AS ${q('hk_ranked')} WHERE ${rows.chosen}`
  return clear
    ? updated(context, withFix, key, chosenRows, duplicate.key, subject)
    : cascade(context, withFix, key, chosenRows, subject, [key])
}

/**
 * The rows whose foreign key points at no parent: their key cleared, or the rows deleted. The
 * parents are read as the fixes before this one leave them, so a parent a fix deletes makes orphans
 * of its children here.
 *
 * @example
 * ```sql
 * -- { orphans: 'null' } on Post.author
 * --   the plan
 * UPDATE "Post" AS "hk_child" SET "authorId" = NULL
 * WHERE "hk_child"."authorId" IS NOT NULL
 *   AND NOT EXISTS (SELECT 1 FROM "User" AS "hk_parent" WHERE "hk_parent"."id" = "hk_child"."authorId")
 * --   the check reads the parents as the fixes before it left them ("hk_fix_2"), not as they are
 * "hk_fix_4" AS (
 *   SELECT "hk_child"."id", CASE WHEN <orphan> THEN NULL ELSE "hk_child"."authorId" END AS "authorId"
 *   FROM "hk_fix_3" AS "hk_child"
 * )
 * -- orphans: 'delete' on MySQL names the alias twice: DELETE `hk_child` FROM `Post` AS `hk_child` WHERE ...
 * ```
 */
export function orphanStep(
  context: FixContext,
  state: FixState,
  entry: FixedTable,
  relation: FixedTable['resolved']['relations'][number],
): FixState {
  const { dialect, keyOf, q, current, version, listOf } = context
  const { table, actual } = entry
  const key = keyOf(table)
  const fk = relation.foreignKey
  const parentTable = { schema: fk.toSchema, table: fk.toTable }
  const from = current(state, key)
  const parentNow = current(state, keyOf(parentTable))
  const child = q('hk_child')
  const parent = q('hk_parent')
  const condition = (source: string) =>
    `${fk.fromColumns.map((c) => `${child}.${q(c)} IS NOT NULL`).join(' AND ')} AND NOT EXISTS (SELECT 1 FROM ${source} AS ${parent} WHERE ${fk.fromColumns
      .map((c, i) => `${parent}.${q(fk.toColumns[i] ?? c)} = ${child}.${q(c)}`)
      .join(' AND ')})`
  const simulated = condition(parentNow === '' ? qualifiedName(dialect, parentTable) : parentNow)
  const base = qualifiedName(dialect, table)
  // MySQL will not read the table an UPDATE or DELETE writes unless the read is materialised first.
  const parentInPlace =
    dialect === 'mysql'
      ? `(SELECT DISTINCT ${fk.toColumns.map(q).join(', ')} FROM ${qualifiedName(dialect, parentTable)})`
      : qualifiedName(dialect, parentTable)
  const inPlace = condition(parentInPlace)
  const clear = relation.orphans === 'null'
  const keyColumns = new Set(fk.fromColumns)
  const next = version(
    state,
    key,
    clear
      ? `SELECT ${actual.columns
          .map((c) =>
            keyColumns.has(c.name)
              ? `CASE WHEN ${simulated} THEN NULL ELSE ${child}.${q(c.name)} END AS ${q(c.name)}`
              : `${child}.${q(c.name)}`,
          )
          .join(', ')} FROM ${from} AS ${child}`
      : `SELECT ${listOf(
          actual.columns.map((c) => c.name),
          child,
        )} FROM ${from} AS ${child} WHERE (${simulated}) IS NOT TRUE`,
  )
  const subject = `${table.model}.${fk.field} → ${fk.toModel}`
  const fix = {
    model: table.model,
    table,
    subject,
    kind: 'orphans',
    inMigration: false,
    action: clear ? 'orphans set to NULL' : 'orphans deleted',
    count: `SELECT COUNT(*) AS ${q('count')} FROM ${from} AS ${child} WHERE ${simulated}`,
    statements: [
      clear
        ? `UPDATE ${base} AS ${child} SET ${fk.fromColumns.map((c) => `${q(c)} = NULL`).join(', ')} WHERE ${inPlace}`
        : `DELETE ${dialect === 'mysql' ? `${child} ` : ''}FROM ${base} AS ${child} WHERE ${inPlace}`,
    ],
    // Over an alias, which MySQL's UPDATE and DELETE with a LIMIT do not take.
    parts: null,
  }
  const withFix = { ...next.state, fixes: [...next.state.fixes, fix] }
  const removed = `SELECT ${listOf(
    actual.columns.map((c) => c.name),
    child,
  )} FROM ${from} AS ${child} WHERE ${simulated}`
  return clear
    ? updated(context, withFix, key, removed, fk.fromColumns, subject)
    : cascade(context, withFix, key, removed, subject, [key])
}

/**
 * What the migration does with the rows of one table, after every fix before it: a column
 * converted by `convert`, an enum value mapped to a member the old type does not have (in the
 * cast on PostgreSQL, over a widened ENUM on MySQL), the rows already there of an added column
 * filled by `nulls`.
 *
 * @example
 * ```sql
 * -- { convert: { sql: 'CAST(NULLIF(TRIM("views"), \'\') AS INTEGER)' } } on Post.views: no statement
 * -- of the plan (the migration's own ALTER takes it, see `rewriteMigration`), and in the check
 * "hk_fix_3" AS (
 *   SELECT "id", CAST((CAST(NULLIF(TRIM("views"), '') AS INTEGER)) AS INTEGER) AS "views", "userCode"
 *   FROM "hk_fix_1"
 * )
 * -- { nulls: '' } on a column the migration adds
 * "hk_fix_5" AS (SELECT "id", "email", "name", "role", '' AS "bio" FROM "hk_fix_2")
 * ```
 */
export function migrationStep(
  context: FixContext,
  state: FixState,
  entry: FixedTable,
  /** The columns whose values move between tables, from `resolveMoves`. */
  moved: ReturnType<typeof resolveMoves>['moved'],
): FixState {
  const { dialect, keyOf, q, current, version } = context
  const { table, actual } = entry
  const key = keyOf(table)
  const from = current(state, key)
  const converted = entry.resolved.columns.filter((c) => !c.added && c.fix.convert !== undefined)
  const enumValuesOf = new Map(actual.columns.toReversed().map((c) => [c.name, c.enumValues]))
  const mappings = entry.resolved.columns.flatMap(({ column, fix, added }) => {
    if (added || column.kind !== 'enum' || dialect === 'sqlite') return []
    const existing = enumValuesOf.get(column.column) ?? null
    if (existing === null) return []
    const members = new Set(existing)
    const late = mappedValues(column, fix.values).filter((m) => !members.has(m.to))
    return late.length === 0 ? [] : [{ column, existing, mapping: late }]
  })
  const fills = entry.resolved.columns.filter((c) => c.added && c.fix.nulls !== undefined)
  const movedIn = moved.filter((m) => !m.created && m.target === table)
  if (converted.length + mappings.length + fills.length + movedIn.length === 0) return state
  const read = (column: string) =>
    dialect === 'postgresql' ? `CAST(${q(column)} AS TEXT)` : q(column)
  const conversionOf = new Map(converted.toReversed().map((each) => [each.column.column, each]))
  const mappingOf = new Map(mappings.toReversed().map((m) => [m.column.column, m]))
  const select = [
    ...actual.columns.map((c) => {
      const conversion = conversionOf.get(c.name)
      if (conversion !== undefined) {
        const sql = `(${conversion.fix.convert?.sql ?? q(c.name)})`
        const type = dialect === 'postgresql' ? postgresType(conversion.column) : null
        return `${type === null ? sql : `CAST(${sql} AS ${type})`} AS ${q(c.name)}`
      }
      const mapping = mappingOf.get(c.name)
      if (mapping !== undefined) {
        return `${caseMap(
          read(c.name),
          mapping.mapping.map((m) => ({
            from: stringLiteral(dialect, m.from),
            to: stringLiteral(dialect, m.to),
          })),
        )} AS ${q(c.name)}`
      }
      return q(c.name)
    }),
    ...fills.map(
      ({ column, fix }) => `${valueSql(dialect, column, fix.nulls ?? null)} AS ${q(column.column)}`,
    ),
    // The check has no table of kept values to read: the source's rows as the fixes leave them.
    ...movedIn.map(
      (m) =>
        `${m.valueFrom(`(SELECT ${m.kept} FROM ${current(state, keyOf(m.source))}) AS ${q('hk_move')}`)} AS ${q(m.column.column)}`,
    ),
  ]
  const next = version(state, key, `SELECT ${select.join(', ')} FROM ${from}`)
  const fixes = [
    ...converted.map(({ column, fix }) => ({
      model: table.model,
      table,
      subject: `${table.model}.${column.field}`,
      kind: 'convert',
      inMigration: true,
      action: `values converted by SQL ${fix.convert?.sql ?? ''}`,
      count: `SELECT COUNT(*) AS ${q('count')} FROM ${from} WHERE ${q(column.column)} IS NOT NULL`,
      statements: [],
      parts: null,
    })),
    ...mappings.map(({ column, mapping }) => ({
      model: table.model,
      table,
      subject: `${table.model}.${column.field}`,
      kind: 'values',
      inMigration: true,
      action: `values mapped by the migration: ${mapping.map((m) => `${m.from} → ${m.to}`).join(', ')}`,
      count: `SELECT COUNT(*) AS ${q('count')} FROM ${from} WHERE ${read(column.column)} IN (${mapping.map((m) => stringLiteral(dialect, m.from)).join(', ')})`,
      statements: [],
      parts: null,
    })),
    ...fills.map(({ column, fix }) => ({
      model: table.model,
      table,
      subject: `${table.model}.${column.field}`,
      kind: 'fill',
      inMigration: true,
      action: `added column filled with ${describe(fix.nulls ?? null)}`,
      count: `SELECT COUNT(*) AS ${q('count')} FROM ${from}`,
      statements: [],
      parts: null,
    })),
  ]
  return { ...next.state, fixes: [...next.state.fixes, ...fixes] }
}
