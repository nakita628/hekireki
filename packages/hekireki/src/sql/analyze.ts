/**
 * The analysis: a parsed statement against the schema becomes a data-flow graph (what feeds
 * what, from the tables up to the result), the lineage of every output column, the row type a
 * driver would hand back, the type of every placeholder, and the problems found on the way.
 *
 * Every relation a query reads — a table, a CTE, a subquery — is a node; every clause that
 * changes the rows — a join, a filter, a grouping, the projection, a sort, a limit — is a node
 * after it; and a subquery inside an expression feeds the clause it sits in with a `lookup`
 * edge. Column references are resolved through the scopes of the query, outer scopes included,
 * so a correlated subquery reads the row of the query around it.
 */
import type {
  Cte,
  Expr,
  FromItem,
  OrderItem,
  Query,
  QueryBody,
  Range,
  SelectCore,
  SelectItem,
  Statement,
  TableName,
} from './ast.js'
import { parseStatements } from './parse.js'
import { literalDataType, toTsType } from './types.js'
import type { Dialect } from './types.js'

type SchemaColumn = {
  readonly name: string
  readonly dataType: string
  readonly nullable: boolean
}

type SchemaTable = {
  readonly name: string
  readonly columns: readonly SchemaColumn[]
}

export type AnalysisSchema = {
  readonly dialect: Dialect
  readonly tables: readonly SchemaTable[]
}

type NodeKind =
  | 'table'
  | 'cte'
  | 'subquery'
  | 'values'
  | 'function'
  | 'join'
  | 'filter'
  | 'aggregate'
  | 'having'
  | 'project'
  | 'distinct'
  | 'sort'
  | 'limit'
  | 'union'
  | 'insert'
  | 'update'
  | 'delete'
  | 'returning'

type NodeColumn = {
  readonly name: string
  readonly dataType: string | null
  readonly used: boolean
}

type GraphNode = {
  readonly id: string
  readonly kind: NodeKind
  readonly label: string
  readonly details: readonly string[]
  readonly range: Range | null
  readonly scope: string
  readonly columns: readonly NodeColumn[]
}

type GraphEdge = {
  readonly id: string
  readonly source: string
  readonly target: string
  readonly label: string | null
  readonly kind: 'flow' | 'lookup'
}

type ColumnSource = { readonly table: string; readonly column: string }

type OutputColumn = {
  readonly name: string
  readonly expression: string
  readonly dataType: string | null
  readonly tsType: string
  readonly nullable: boolean | null
  readonly sources: readonly ColumnSource[]
}

type TableRef = {
  readonly nodeId: string
  readonly name: string
  readonly alias: string | null
  readonly scope: string
  readonly known: boolean
  readonly columnsUsed: readonly string[]
  readonly range: Range
}

type Parameter = {
  readonly index: number
  readonly placeholder: string
  readonly dataType: string | null
  readonly tsType: string
  readonly nullable: boolean | null
  readonly context: string
}

type Diagnostic = {
  readonly severity: 'error' | 'warning' | 'info'
  readonly message: string
  readonly range: Range | null
}

type StatementKind = 'select' | 'insert' | 'update' | 'delete' | 'other' | 'invalid'

export type StatementAnalysis = {
  readonly kind: StatementKind
  readonly text: string
  readonly range: Range
  readonly nodes: readonly GraphNode[]
  readonly edges: readonly GraphEdge[]
  readonly tables: readonly TableRef[]
  readonly columns: readonly OutputColumn[]
  readonly parameters: readonly Parameter[]
  readonly diagnostics: readonly Diagnostic[]
  readonly rowType: string
  readonly paramsType: string
}

type Analysis = { readonly statements: readonly StatementAnalysis[] }

// --- internal shapes ---------------------------------------------------------------------------

type TypeInfo = {
  readonly dataType: string | null
  readonly tsType: string
  readonly nullable: boolean | null
  readonly sources: readonly ColumnSource[]
}

type Resolved = TypeInfo & { readonly name: string; readonly expression: string }

type Relation = {
  /** The name a column reference qualifies with, lowercased. */
  readonly key: string
  readonly display: string
  readonly nodeId: string
  readonly columns: readonly Resolved[]
  /** Whether the column list is complete, so an unknown column is a mistake rather than a gap. */
  readonly known: boolean
  /** The base table for lineage of an unknown column, when there is one. */
  readonly tableName: string | null
  readonly outerNullable: boolean
  readonly used: Set<string>
}

type Scope = {
  readonly relations: readonly Relation[]
  readonly outer: Scope | null
  readonly ctes: ReadonlyMap<
    string,
    { readonly nodeId: string; readonly columns: readonly Resolved[] }
  >
}

type MutableTableRef = {
  readonly nodeId: string
  readonly name: string
  readonly alias: string | null
  readonly scope: string
  readonly known: boolean
  readonly range: Range
  readonly used: Set<string>
  readonly schemaColumns: readonly SchemaColumn[]
}

type Context = {
  readonly dialect: Dialect
  readonly text: string
  readonly tables: ReadonlyMap<string, SchemaTable>
  readonly nodes: GraphNode[]
  readonly edges: GraphEdge[]
  readonly refs: MutableTableRef[]
  readonly diagnostics: Diagnostic[]
  readonly params: {
    readonly placeholder: string
    readonly type: TypeInfo
    readonly context: string
    readonly range: Range
  }[]
  counter: number
}

const UNKNOWN: TypeInfo = { dataType: null, tsType: 'unknown', nullable: null, sources: [] }

function nextId(ctx: Context) {
  ctx.counter += 1
  return `n${ctx.counter}`
}

/**
 * The text of a node with its whitespace collapsed, cut to `limit` with an ellipsis. It is read
 * for every expression a placeholder may sit in, so it stops reading once it has enough rather
 * than collapsing the whole range first: a long chain of conditions is read once per term, not
 * once per term for the whole chain.
 */
function snippet(ctx: Context, range: Range | null, limit = 120) {
  if (range === null) return ''
  let text = ''
  // A run of whitespace becomes one space, written only when a word follows it, so what is read
  // is the trimmed text from its start.
  let pendingSpace = false
  for (let at = range.start; at < range.end && text.length <= limit; at += 1) {
    const char = ctx.text[at] ?? ''
    if (/\s/u.test(char)) {
      pendingSpace = text.length > 0
    } else {
      text += pendingSpace ? ` ${char}` : char
      pendingSpace = false
    }
  }
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

function addNode(ctx: Context, node: Omit<GraphNode, 'id'>) {
  const id = nextId(ctx)
  ctx.nodes.push({ id, ...node })
  return id
}

function addEdge(
  ctx: Context,
  source: string,
  target: string,
  label: string | null = null,
  kind: 'flow' | 'lookup' = 'flow',
) {
  ctx.edges.push({ id: `${source}->${target}:${ctx.edges.length}`, source, target, label, kind })
}

function warn(
  ctx: Context,
  message: string,
  range: Range | null,
  severity: Diagnostic['severity'] = 'warning',
) {
  ctx.diagnostics.push({ severity, message, range })
}

function typeOfColumn(ctx: Context, column: SchemaColumn): TypeInfo {
  return {
    dataType: column.dataType,
    tsType: toTsType(ctx.dialect, column.dataType),
    nullable: column.nullable,
    sources: [],
  }
}

function nullableOr(...types: readonly TypeInfo[]): boolean | null {
  if (types.some((type) => type.nullable === true)) return true
  if (types.every((type) => type.nullable === false)) return false
  return null
}

function withNullable(type: TypeInfo, nullable: boolean | null): TypeInfo {
  return { ...type, nullable }
}

function booleanType(
  ctx: Context,
  nullable: boolean | null,
  sources: readonly ColumnSource[],
): TypeInfo {
  return {
    dataType: literalDataType(ctx.dialect, 'boolean'),
    tsType: toTsType(ctx.dialect, literalDataType(ctx.dialect, 'boolean')),
    nullable,
    sources,
  }
}

function numberType(
  ctx: Context,
  nullable: boolean | null,
  sources: readonly ColumnSource[],
): TypeInfo {
  return { dataType: literalDataType(ctx.dialect, 'number'), tsType: 'number', nullable, sources }
}

function stringType(
  ctx: Context,
  nullable: boolean | null,
  sources: readonly ColumnSource[],
): TypeInfo {
  return { dataType: literalDataType(ctx.dialect, 'string'), tsType: 'string', nullable, sources }
}

function sourcesOf(...types: readonly TypeInfo[]): readonly ColumnSource[] {
  const seen = new Set<string>()
  return types
    .flatMap((type) => type.sources)
    .filter((source) => {
      const key = `${source.table}.${source.column}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

// --- column resolution ---------------------------------------------------------------------------

function findRelationByKey(scope: Scope | null, key: string): Relation | null {
  if (scope === null) return null
  return (
    scope.relations.find((relation) => relation.key === key) ?? findRelationByKey(scope.outer, key)
  )
}

function findRelation(scope: Scope | null, qualifier: string): Relation | null {
  const key = qualifier.toLowerCase()
  const exact = findRelationByKey(scope, key)
  if (exact !== null || !key.includes('.')) return exact
  // `schema.table.column`, as Prisma Client writes every reference (`main`.`User`.`id`,
  // "public"."User"."id"): the table is the last part of the qualifier.
  return findRelationByKey(scope, key.split('.').at(-1) ?? key)
}

// The columns of a relation by lowercased name, the first of a name winning as a scan would,
// kept by the column list: a relation copied for an outer join shares the list, and the index.
const columnIndexes = new WeakMap<readonly Resolved[], ReadonlyMap<string, Resolved>>()

function columnOf(relation: Relation, name: string) {
  const known = columnIndexes.get(relation.columns)
  const index =
    known ??
    relation.columns.reduce((map, column) => {
      const key = column.name.toLowerCase()
      return map.has(key) ? map : map.set(key, column)
    }, new Map<string, Resolved>())
  if (known === undefined) columnIndexes.set(relation.columns, index)
  return index.get(name.toLowerCase()) ?? null
}

function fromRelation(relation: Relation, name: string): TypeInfo {
  relation.used.add(name)
  const column = columnOf(relation, name)
  if (column !== null) {
    return { ...column, nullable: relation.outerNullable ? true : column.nullable }
  }
  return {
    ...UNKNOWN,
    nullable: relation.outerNullable ? true : null,
    sources: relation.tableName === null ? [] : [{ table: relation.tableName, column: name }],
  }
}

/** The column a reference names, found in the nearest scope that has it. */
function resolveColumn(
  ctx: Context,
  scope: Scope,
  qualifier: string | null,
  name: string,
  range: Range,
  aliases: ReadonlyMap<string, TypeInfo> | null,
): TypeInfo {
  if (qualifier !== null) {
    const relation = findRelation(scope, qualifier)
    if (relation === null) {
      warn(ctx, `"${qualifier}" is not a table or alias in scope`, range)
      return UNKNOWN
    }
    if (relation.known && columnOf(relation, name) === null) {
      warn(ctx, `"${relation.display}" has no column "${name}"`, range)
    }
    return fromRelation(relation, name)
  }
  const aliased = aliases?.get(name.toLowerCase())
  if (aliased !== undefined) return aliased
  const search = (current: Scope | null): TypeInfo | null => {
    if (current === null) return null
    const lower = name.toLowerCase()
    const holders = current.relations.filter((relation) => columnOf(relation, lower) !== null)
    const first = holders[0]
    if (first !== undefined) {
      if (holders.length > 1) {
        warn(
          ctx,
          `"${name}" is ambiguous: it is a column of ${holders.map((relation) => `"${relation.display}"`).join(' and ')}`,
          range,
        )
      }
      return fromRelation(first, name)
    }
    const unknowns = current.relations.filter((relation) => !relation.known)
    const only = unknowns[0]
    if (only !== undefined && unknowns.length === 1 && current.relations.length === 1) {
      return fromRelation(only, name)
    }
    if (unknowns.length > 0) return { ...UNKNOWN }
    return search(current.outer)
  }
  const found = search(scope)
  if (found !== null) return found
  if (scope.relations.length > 0 || scope.outer !== null) {
    warn(ctx, `Unknown column "${name}"`, range)
  }
  return UNKNOWN
}

// --- expression typing -----------------------------------------------------------------------------

const AGGREGATES = new Set([
  'count',
  'sum',
  'avg',
  'min',
  'max',
  'total',
  'group_concat',
  'string_agg',
  'array_agg',
  'json_agg',
  'jsonb_agg',
  'json_group_array',
  'json_group_object',
  'bool_and',
  'bool_or',
  'every',
  'json_arrayagg',
  'json_objectagg',
  'bit_and',
  'bit_or',
  'stddev',
  'variance',
  'percentile_cont',
  'percentile_disc',
])
const NUMBER_FUNCTIONS = new Set([
  'count',
  'sum',
  'avg',
  'total',
  'abs',
  'round',
  'floor',
  'ceil',
  'ceiling',
  'random',
  'length',
  'char_length',
  'character_length',
  'octet_length',
  'instr',
  'position',
  'strpos',
  'row_number',
  'rank',
  'dense_rank',
  'ntile',
  'percent_rank',
  'cume_dist',
  'sign',
  'sqrt',
  'power',
  'pow',
  'exp',
  'ln',
  'log',
  'log10',
  'log2',
  'mod',
  'pi',
  'trunc',
  'truncate',
  'div',
  'width_bucket',
  'cardinality',
  'array_length',
  'json_array_length',
  'stddev',
  'variance',
  'extract',
  'date_part',
  'unixepoch',
  'julianday',
  'last_insert_rowid',
  'changes',
  'total_changes',
  'bit_length',
  'ascii',
  'unicode',
  'day',
  'month',
  'year',
  'hour',
  'minute',
  'second',
  'dayofweek',
  'dayofyear',
  'week',
  'quarter',
  'timestampdiff',
  'datediff',
  'found_rows',
  'row_count',
])
const STRING_FUNCTIONS = new Set([
  'lower',
  'upper',
  'trim',
  'ltrim',
  'rtrim',
  'btrim',
  'substr',
  'substring',
  'replace',
  'concat',
  'concat_ws',
  'group_concat',
  'string_agg',
  'format',
  'to_char',
  'lpad',
  'rpad',
  'left',
  'right',
  'reverse',
  'repeat',
  'initcap',
  'md5',
  'sha1',
  'sha2',
  'hex',
  'quote',
  'typeof',
  'printf',
  'strftime',
  'date',
  'time',
  'datetime',
  'timediff',
  'char',
  'chr',
  'translate',
  'regexp_replace',
  'split_part',
  'to_hex',
  'encode',
  'decode',
  'uuid',
  'gen_random_uuid',
  'json_extract',
  'json_quote',
  'json_type',
  'json_group_array',
  'json_group_object',
  'json',
  'json_object',
  'json_array',
  'json_build_object',
  'json_build_array',
  'to_json',
  'row_to_json',
  'json_agg',
  'jsonb_agg',
  'jsonb_build_object',
  'jsonb_build_array',
  'to_jsonb',
  'json_arrayagg',
  'json_objectagg',
  'json_unquote',
  'json_set',
  'json_insert',
  'json_replace',
  'json_remove',
  'json_patch',
  'array_to_string',
  'nullif',
  'current_user',
  'session_user',
  'version',
  'database',
  'schema',
  'user',
  'sqlite_version',
  'date_format',
  'time_format',
  'inet_ntoa',
  'soundex',
  'space',
  'elt',
  'field',
  'mid',
  'substring_index',
  'ucase',
  'lcase',
  'bin',
  'oct',
  'conv',
  'unhex',
  'compress',
  'uncompress',
  'aes_encrypt',
  'aes_decrypt',
  'to_base64',
  'from_base64',
  'convert',
  'group_concat_ws',
])
const BOOLEAN_FUNCTIONS = new Set([
  'bool_and',
  'bool_or',
  'every',
  'exists',
  'isnull',
  'is_valid_json',
  'json_valid',
  'starts_with',
  'jsonb_exists',
  'pg_is_in_recovery',
  'regexp_like',
  'like',
])
const DATE_FUNCTIONS = new Set([
  'now',
  'current_timestamp',
  'current_date',
  'current_time',
  'localtimestamp',
  'localtime',
  'date_trunc',
  'to_timestamp',
  'to_date',
  'make_date',
  'make_timestamp',
  'age',
  'curdate',
  'curtime',
  'sysdate',
  'utc_timestamp',
  'utc_date',
  'from_unixtime',
  'date_add',
  'date_sub',
  'adddate',
  'subdate',
  'str_to_date',
  'timestamp',
  'last_day',
  'makedate',
])

const DATE_TYPES: { readonly [dialect in Dialect]: string } = {
  sqlite: 'TEXT',
  mysql: 'datetime',
  postgresql: 'timestamp',
}

const JSON_TYPES: { readonly [dialect in Dialect]: string } = {
  sqlite: 'TEXT',
  mysql: 'json',
  postgresql: 'jsonb',
}

function dateType(
  ctx: Context,
  nullable: boolean | null,
  sources: readonly ColumnSource[],
): TypeInfo {
  const dataType = DATE_TYPES[ctx.dialect]
  return { dataType, tsType: toTsType(ctx.dialect, dataType), nullable, sources }
}

function isAggregateCall(expr: Expr): boolean {
  if (expr.type === 'call') return expr.over === null && AGGREGATES.has(expr.name.toLowerCase())
  return false
}

/** Whether an aggregate appears anywhere in the expression (outside subqueries). */
function hasAggregate(expr: Expr): boolean {
  if (isAggregateCall(expr)) return true
  return childExpressions(expr).some((child) => hasAggregate(child))
}

type ExprOf<K extends Expr['type']> = Extract<Expr, { readonly type: K }>

/** The expressions that hold no other expression of their own: a subquery's are its own. */
const LEAF_TYPES = ['column', 'star', 'literal', 'param', 'exists', 'subquery', 'raw'] as const
const LEAVES: ReadonlySet<string> = new Set(LEAF_TYPES)

function isLeaf(expr: Expr): expr is ExprOf<(typeof LEAF_TYPES)[number]> {
  return LEAVES.has(expr.type)
}

/** The predicates, which are booleans. */
const PREDICATE_TYPES = ['in', 'between', 'like', 'is', 'exists'] as const
const PREDICATES: ReadonlySet<string> = new Set(PREDICATE_TYPES)

function isPredicate(expr: Expr): expr is ExprOf<(typeof PREDICATE_TYPES)[number]> {
  return PREDICATES.has(expr.type)
}

/** What a type cannot be read from: a star, a placeholder, raw text. */
const OPAQUE_TYPES = ['star', 'param', 'raw'] as const
const OPAQUE: ReadonlySet<string> = new Set(OPAQUE_TYPES)

function isOpaque(expr: Expr): expr is ExprOf<(typeof OPAQUE_TYPES)[number]> {
  return OPAQUE.has(expr.type)
}

function childExpressions(expr: Expr): readonly Expr[] {
  return isLeaf(expr) ? [] : branchChildren(expr)
}

function branchChildren(expr: Exclude<Expr, ExprOf<(typeof LEAF_TYPES)[number]>>): readonly Expr[] {
  if (expr.type === 'binary') return [expr.left, expr.right]
  if (expr.type === 'unary') return [expr.operand]
  if (expr.type === 'call') return callChildren(expr)
  if (expr.type === 'cast' || expr.type === 'is') return [expr.expr]
  if (expr.type === 'case') return caseChildren(expr)
  if (expr.type === 'in') return [expr.expr, ...(expr.list ?? [])]
  if (expr.type === 'between') return [expr.expr, expr.low, expr.high]
  if (expr.type === 'like') return [expr.expr, expr.pattern]
  return expr.items
}

function callChildren(expr: Extract<Expr, { type: 'call' }>): readonly Expr[] {
  return [
    ...expr.args,
    ...(expr.over?.partitionBy ?? []),
    ...(expr.over?.orderBy.map((item) => item.expr) ?? []),
  ]
}

function caseChildren(expr: Extract<Expr, { type: 'case' }>): readonly Expr[] {
  return [
    ...(expr.operand === null ? [] : [expr.operand]),
    ...expr.whens.flatMap((branch) => [branch.when, branch.result]),
    ...(expr.otherwise === null ? [] : [expr.otherwise]),
  ]
}

/** The subqueries nested directly in an expression (not those inside deeper subqueries). */
function subqueriesOf(expr: Expr): readonly Query[] {
  if (expr.type === 'exists' || expr.type === 'subquery') return [expr.query]
  if (expr.type === 'in') {
    return [
      ...(expr.subquery === null ? [] : [expr.subquery]),
      ...(expr.expr.type === 'column' ? [] : subqueriesOf(expr.expr)),
      ...(expr.list ?? []).flatMap((item) => subqueriesOf(item)),
    ]
  }
  return childExpressions(expr).flatMap((child) => subqueriesOf(child))
}

type Typing = {
  readonly ctx: Context
  readonly scope: Scope
  readonly aliases: ReadonlyMap<string, TypeInfo> | null
  /** Where nested subqueries hang their output, when they are part of a clause node. */
  readonly lookups: Map<Query, string>
}

function typeOf(t: Typing, expr: Expr): TypeInfo {
  if (isPredicate(expr)) return typeOfPredicate(t, expr)
  if (isOpaque(expr)) return UNKNOWN
  switch (expr.type) {
    case 'column':
      return resolveColumn(t.ctx, t.scope, expr.table, expr.name, expr.range, t.aliases)
    case 'literal':
      return typeOfLiteral(t.ctx, expr)
    case 'binary':
      return typeOfBinary(t, expr)
    case 'unary':
      return typeOfUnary(t, expr)
    case 'call':
      return typeOfCall(t, expr)
    case 'cast': {
      const inner = typeOf(t, expr.expr)
      return {
        dataType: expr.to,
        tsType: toTsType(t.ctx.dialect, expr.to),
        nullable: inner.nullable,
        sources: inner.sources,
      }
    }
    case 'case':
      return typeOfCase(t, expr)
    case 'subquery':
      return typeOfSubquery(t, expr)
    case 'list': {
      const items = expr.items.map((item) => typeOf(t, item))
      return { ...UNKNOWN, nullable: nullableOr(...items), sources: sourcesOf(...items) }
    }
    default:
      return UNKNOWN
  }
}

/** IN, BETWEEN, LIKE, IS and EXISTS, which are booleans. */
function typeOfPredicate(t: Typing, expr: ExprOf<(typeof PREDICATE_TYPES)[number]>): TypeInfo {
  const { ctx } = t
  switch (expr.type) {
    case 'in': {
      const left = typeOf(t, expr.expr)
      const items = (expr.list ?? []).map((item) => typeOf(t, item))
      return booleanType(ctx, nullableOr(left, ...items), sourcesOf(left, ...items))
    }
    case 'between': {
      const parts = [typeOf(t, expr.expr), typeOf(t, expr.low), typeOf(t, expr.high)]
      return booleanType(ctx, nullableOr(...parts), sourcesOf(...parts))
    }
    case 'like': {
      const parts = [typeOf(t, expr.expr), typeOf(t, expr.pattern)]
      return booleanType(ctx, nullableOr(...parts), sourcesOf(...parts))
    }
    case 'is': {
      const inner = typeOf(t, expr.expr)
      return booleanType(ctx, false, inner.sources)
    }
    case 'exists':
      return booleanType(ctx, false, [])
    default:
      return UNKNOWN
  }
}

function typeOfLiteral(ctx: Context, expr: Extract<Expr, { type: 'literal' }>): TypeInfo {
  if (expr.kind === 'null') {
    return { dataType: null, tsType: 'null', nullable: true, sources: [] }
  }
  return {
    dataType: literalDataType(ctx.dialect, expr.kind),
    tsType:
      expr.kind === 'boolean'
        ? toTsType(ctx.dialect, literalDataType(ctx.dialect, 'boolean'))
        : expr.kind,
    nullable: false,
    sources: [],
  }
}

const COMPARISON_OPERATORS = new Set([
  '=',
  '<>',
  '!=',
  '<',
  '>',
  '<=',
  '>=',
  '<=>',
  '~',
  '!~',
  '~*',
  '!~*',
  '@>',
  '<@',
])

const ARITHMETIC_OPERATORS = new Set(['+', '-', '*', '/', '%', '^', '**'])

function typeOfBinary(t: Typing, expr: Extract<Expr, { type: 'binary' }>): TypeInfo {
  const { ctx } = t
  const left = typeOf(t, expr.left)
  const right = typeOf(t, expr.right)
  const sources = sourcesOf(left, right)
  const nullable = nullableOr(left, right)
  if (expr.op === 'AND' || expr.op === 'OR' || expr.op.startsWith('IS ')) {
    return booleanType(ctx, nullable, sources)
  }
  if (COMPARISON_OPERATORS.has(expr.op)) return booleanType(ctx, nullable, sources)
  if (expr.op === '||') return stringType(ctx, nullable, sources)
  if (expr.op === '->' || expr.op === '#>') return { ...UNKNOWN, nullable: true, sources }
  if (expr.op === '->>' || expr.op === '#>>') return stringType(ctx, true, sources)
  if (expr.op === '[]') return { ...UNKNOWN, nullable: true, sources }
  if (ARITHMETIC_OPERATORS.has(expr.op)) {
    // Date arithmetic keeps the date; everything else is a number.
    const dated = [left, right].find((side) => side.tsType === 'Date')
    return dated === undefined
      ? numberType(ctx, nullable, sources)
      : { ...dated, nullable, sources }
  }
  return { ...UNKNOWN, nullable, sources }
}

function typeOfUnary(t: Typing, expr: Extract<Expr, { type: 'unary' }>): TypeInfo {
  const operand = typeOf(t, expr.operand)
  if (expr.op === 'NOT' || expr.op === '!') {
    return booleanType(t.ctx, operand.nullable, operand.sources)
  }
  return { ...operand, tsType: operand.tsType === 'unknown' ? 'number' : operand.tsType }
}

function typeOfCase(t: Typing, expr: Extract<Expr, { type: 'case' }>): TypeInfo {
  const branches = expr.whens.map((branch) => typeOf(t, branch.result))
  const otherwise = expr.otherwise === null ? null : typeOf(t, expr.otherwise)
  const all = [...branches, ...(otherwise === null ? [] : [otherwise])]
  const typed =
    all.find((branch) => branch.tsType !== 'null' && branch.tsType !== 'unknown') ??
    all[0] ??
    UNKNOWN
  const conditions = [
    ...(expr.operand === null ? [] : [typeOf(t, expr.operand)]),
    ...expr.whens.map((branch) => typeOf(t, branch.when)),
  ]
  return {
    ...typed,
    nullable: otherwise === null ? true : nullableOr(...all),
    sources: sourcesOf(...all, ...conditions),
  }
}

function typeOfSubquery(t: Typing, expr: Extract<Expr, { type: 'subquery' }>): TypeInfo {
  const built = buildQuery(t.ctx, expr.query, t.scope, 'subquery')
  const target = t.lookups.get(expr.query)
  if (target !== undefined) addEdge(t.ctx, built.nodeId, target, 'scalar', 'lookup')
  const first = built.columns[0]
  return first === undefined ? UNKNOWN : { ...first, nullable: true }
}

/** What a function call reads its type from. */
type CallTyping = {
  readonly ctx: Context
  readonly name: string
  readonly args: readonly TypeInfo[]
  readonly sources: readonly ColumnSource[]
  readonly argNullable: boolean | null
  readonly windowed: boolean
}

function typeOfCall(t: Typing, expr: Extract<Expr, { type: 'call' }>): TypeInfo {
  const name = expr.name.toLowerCase().split('.').at(-1) ?? ''
  const args = expr.args.filter((arg) => arg.type !== 'star').map((arg) => typeOf(t, arg))
  const call: CallTyping = {
    ctx: t.ctx,
    name,
    args,
    sources: sourcesOf(...args),
    argNullable: nullableOr(...args),
    windowed: expr.over !== null,
  }
  return (
    coalescedType(call) ??
    conditionalType(call) ??
    pickedType(call) ??
    aggregatedType(call) ??
    arrayType(call) ??
    jsonType(call) ??
    familyType(call)
  )
}

const COALESCING = new Set(['coalesce', 'ifnull', 'nvl'])

/** Whether some, all or none of the arguments may be NULL, for COALESCE: null when unknown. */
function coalescedNullable(args: readonly TypeInfo[]) {
  if (args.length === 0) return null
  if (args.every((arg) => arg.nullable === true)) return true
  return args.some((arg) => arg.nullable === false) ? false : null
}

/** COUNT, COALESCE and its kin, NULLIF. */
function coalescedType(call: CallTyping): TypeInfo | null {
  const { ctx, name, args, sources } = call
  if (name === 'count') return numberType(ctx, false, sources)
  if (COALESCING.has(name) || (name === 'isnull' && args.length === 2)) {
    const typed =
      args.find((arg) => arg.tsType !== 'null' && arg.tsType !== 'unknown') ?? args[0] ?? UNKNOWN
    return { ...typed, nullable: coalescedNullable(args), sources }
  }
  if (name === 'nullif') return { ...(args[0] ?? UNKNOWN), nullable: true, sources }
  return null
}

/** IIF and IF: the type of the branch that has one. */
function conditionalType(call: CallTyping): TypeInfo | null {
  const { name, args, sources } = call
  if (name !== 'iif' && name !== 'if') return null
  const [, then, otherwise] = args
  const typed =
    [then, otherwise].find(
      (arg) => arg !== undefined && arg.tsType !== 'null' && arg.tsType !== 'unknown',
    ) ??
    then ??
    UNKNOWN
  return {
    ...typed,
    nullable: nullableOr(...[then, otherwise].filter((arg) => arg !== undefined)),
    sources,
  }
}

const PICKING = new Set([
  'min',
  'max',
  'first_value',
  'last_value',
  'lag',
  'lead',
  'nth_value',
  'any_value',
])

/** MIN, MAX and the window functions that pick one of the values: the type of the value. */
function pickedType(call: CallTyping): TypeInfo | null {
  const { name, args, sources, windowed } = call
  if (!PICKING.has(name)) return null
  const first = args[0] ?? UNKNOWN
  return {
    ...first,
    nullable: !windowed || name === 'lag' || name === 'lead' ? true : first.nullable,
    sources,
  }
}

const AVERAGING = new Set(['sum', 'avg', 'stddev', 'variance'])
const RANKING = new Set(['row_number', 'rank', 'dense_rank', 'ntile'])

/** SUM, AVG and the like, and the ranking window functions. */
function aggregatedType(call: CallTyping): TypeInfo | null {
  const { ctx, name, args, sources } = call
  if (AVERAGING.has(name)) {
    const first = args[0] ?? UNKNOWN
    const kept =
      first.tsType === 'string' && ctx.dialect !== 'sqlite' ? first : numberType(ctx, true, sources)
    return { ...kept, nullable: true, sources }
  }
  return RANKING.has(name) ? numberType(ctx, false, sources) : null
}

function arrayType(call: CallTyping): TypeInfo | null {
  const { name, args, sources } = call
  if (name !== 'array_agg' && name !== 'array') return null
  const first = args[0] ?? UNKNOWN
  return {
    dataType: first.dataType === null ? null : `${first.dataType}[]`,
    tsType: `${first.tsType === 'unknown' ? 'unknown' : first.tsType}[]`,
    nullable: name === 'array_agg',
    sources,
  }
}

const JSON_FUNCTIONS = new Set([
  'json_agg',
  'jsonb_agg',
  'json_object',
  'json_build_object',
  'jsonb_build_object',
  'to_json',
  'to_jsonb',
  'row_to_json',
  'json_extract',
  'json',
])

function jsonType(call: CallTyping): TypeInfo | null {
  const { ctx, name, sources, argNullable } = call
  if (!JSON_FUNCTIONS.has(name)) return null
  return {
    dataType: JSON_TYPES[ctx.dialect],
    tsType: ctx.dialect === 'sqlite' ? 'string' : 'unknown',
    nullable: argNullable,
    sources,
  }
}

/** A function of a known family: numbers, booleans, dates, strings; anything else is unknown. */
function familyType(call: CallTyping): TypeInfo {
  const { ctx, name, args, sources, argNullable } = call
  if (NUMBER_FUNCTIONS.has(name)) return numberType(ctx, argNullable, sources)
  if (BOOLEAN_FUNCTIONS.has(name)) return booleanType(ctx, argNullable, sources)
  // Without arguments (`now()`) there is nothing to be NULL.
  const nullable = args.length === 0 ? false : argNullable
  if (DATE_FUNCTIONS.has(name)) return dateType(ctx, nullable, sources)
  if (STRING_FUNCTIONS.has(name)) return stringType(ctx, nullable, sources)
  return { ...UNKNOWN, nullable: argNullable, sources }
}

// --- parameters -------------------------------------------------------------------------------------

/** Records every placeholder with the type of what it stands beside. */
function collectParams(t: Typing, expr: Expr, expected: TypeInfo | null, context: string) {
  const { ctx } = t
  if (expr.type === 'param') {
    recordParam(ctx, expr, expected, context)
    return
  }
  if (isLeaf(expr)) return
  const typeQuietly = quietTyper(t)
  switch (expr.type) {
    case 'binary':
      collectBinaryParams(t, expr, typeQuietly)
      return
    case 'in':
      collectInParams(t, expr, typeQuietly)
      return
    case 'between':
      collectBetweenParams(t, expr, typeQuietly)
      return
    case 'like': {
      const text = snippet(ctx, expr.range)
      collectParams(t, expr.expr, stringType(ctx, false, []), text)
      collectParams(t, expr.pattern, stringType(ctx, false, []), text)
      return
    }
    case 'call': {
      const text = snippet(ctx, expr.range)
      for (const arg of expr.args) collectParams(t, arg, null, text)
      return
    }
    case 'cast':
      collectParams(
        t,
        expr.expr,
        { dataType: expr.to, tsType: toTsType(ctx.dialect, expr.to), nullable: false, sources: [] },
        snippet(ctx, expr.range),
      )
      return
    case 'case':
      collectCaseParams(t, expr, typeQuietly)
      return
    case 'unary':
      collectUnaryParams(t, expr)
      return
    case 'is':
      collectParams(t, expr.expr, null, snippet(ctx, expr.range))
      return
    case 'list':
      for (const item of expr.items) collectParams(t, item, null, context)
  }
}

function recordParam(
  ctx: Context,
  expr: ExprOf<'param'>,
  expected: TypeInfo | null,
  context: string,
) {
  ctx.params.push({
    placeholder: expr.placeholder,
    type: expected ?? UNKNOWN,
    context,
    range: expr.range,
  })
}

function collectUnaryParams(t: Typing, expr: ExprOf<'unary'>) {
  const { ctx } = t
  collectParams(
    t,
    expr.operand,
    expr.op === 'NOT' ? booleanType(ctx, false, []) : numberType(ctx, false, []),
    snippet(ctx, expr.range),
  )
}

/**
 * Types the other side of a placeholder. Typing it draws nothing and records nothing: a subquery
 * there is built again on the quiet context, and its own placeholders are collected where it stands.
 */
function quietTyper(t: Typing) {
  const quietTyping: Typing = {
    ...t,
    ctx: { ...t.ctx, diagnostics: [], nodes: [], edges: [], refs: [], params: [] },
  }
  return (candidate: Expr): TypeInfo | null =>
    candidate.type === 'param' || candidate.type === 'subquery' || candidate.type === 'exists'
      ? null
      : typeOf(quietTyping, candidate)
}

type QuietTyper = ReturnType<typeof quietTyper>

const PARAM_COMPARISONS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', '<=>'])

function collectBinaryParams(t: Typing, expr: ExprOf<'binary'>, typeQuietly: QuietTyper) {
  const { ctx } = t
  const placeholder = expr.left.type === 'param' || expr.right.type === 'param'
  const leftType = placeholder ? typeQuietly(expr.left) : null
  const rightType = placeholder ? typeQuietly(expr.right) : null
  const text = snippet(ctx, expr.range)
  collectParams(t, expr.left, besideType(ctx, expr.op, rightType), text)
  collectParams(t, expr.right, besideType(ctx, expr.op, leftType), text)
}

/** The type a placeholder takes from the other side of an operator. */
function besideType(ctx: Context, op: string, other: TypeInfo | null): TypeInfo | null {
  if (PARAM_COMPARISONS.has(op)) {
    return other === null ? null : withNullable(other, op === '<=>' ? other.nullable : false)
  }
  if (ARITHMETIC_OPERATORS.has(op)) {
    return other === null || other.tsType === 'unknown' ? numberType(ctx, false, []) : other
  }
  if (op === '||') return stringType(ctx, false, [])
  return other
}

function collectInParams(t: Typing, expr: ExprOf<'in'>, typeQuietly: QuietTyper) {
  const left = expr.expr.type === 'param' ? null : typeQuietly(expr.expr)
  const text = snippet(t.ctx, expr.range)
  collectParams(t, expr.expr, null, text)
  for (const item of expr.list ?? []) {
    collectParams(t, item, left === null ? null : withNullable(left, false), text)
  }
}

function collectBetweenParams(t: Typing, expr: ExprOf<'between'>, typeQuietly: QuietTyper) {
  const left = typeQuietly(expr.expr)
  const bound = left === null ? null : withNullable(left, false)
  const text = snippet(t.ctx, expr.range)
  collectParams(t, expr.expr, null, text)
  collectParams(t, expr.low, bound, text)
  collectParams(t, expr.high, bound, text)
}

function collectCaseParams(t: Typing, expr: ExprOf<'case'>, typeQuietly: QuietTyper) {
  const { ctx } = t
  const text = snippet(ctx, expr.range, 60)
  const operand = expr.operand === null ? null : typeQuietly(expr.operand)
  if (expr.operand !== null) collectParams(t, expr.operand, null, text)
  for (const branch of expr.whens) {
    collectParams(
      t,
      branch.when,
      operand === null ? booleanType(ctx, false, []) : withNullable(operand, false),
      text,
    )
    collectParams(t, branch.result, null, text)
  }
  if (expr.otherwise !== null) collectParams(t, expr.otherwise, null, text)
}

// --- FROM ---------------------------------------------------------------------------------------------

type FromResult = { readonly nodeId: string; readonly relations: readonly Relation[] }

function lookupTable(ctx: Context, name: TableName) {
  return ctx.tables.get(name.name.toLowerCase()) ?? null
}

function tableRelation(
  ctx: Context,
  item: Extract<FromItem, { type: 'table' }>,
  scope: Scope,
  scopeName: string,
): FromResult {
  const cte = scope.ctes.get(item.table.name.toLowerCase()) ?? findCte(scope.outer, item.table.name)
  const alias = item.alias ?? item.table.name
  if (cte !== null && item.table.schema === null) {
    const relation: Relation = {
      key: alias.toLowerCase(),
      display: alias,
      nodeId: cte.nodeId,
      columns: cte.columns,
      known: cte.columns.length > 0,
      tableName: null,
      outerNullable: false,
      used: new Set(),
    }
    return { nodeId: cte.nodeId, relations: [relation] }
  }
  const table = lookupTable(ctx, item.table)
  const known = table !== null
  const display =
    item.table.schema === null ? item.table.name : `${item.table.schema}.${item.table.name}`
  if (!known) {
    warn(
      ctx,
      `Unknown table "${display}"`,
      item.table.range,
      ctx.tables.size === 0 ? 'info' : 'warning',
    )
  }
  const tableName = table?.name ?? item.table.name
  const schemaColumns = table?.columns ?? []
  const columns: Resolved[] = schemaColumns.map((column) => ({
    dataType: column.dataType,
    tsType: toTsType(ctx.dialect, column.dataType),
    nullable: column.nullable,
    name: column.name,
    expression: column.name,
    sources: [{ table: tableName, column: column.name }],
  }))
  const nodeId = addNode(ctx, {
    kind: 'table',
    label: item.alias === null ? display : `${display} AS ${item.alias}`,
    details: known ? [] : ['not in the schema'],
    range: item.range,
    scope: scopeName,
    columns: columns.map((column) => ({
      name: column.name,
      dataType: column.dataType,
      used: false,
    })),
  })
  const used = new Set<string>()
  ctx.refs.push({
    nodeId,
    name: tableName,
    alias: item.alias,
    scope: scopeName,
    known,
    range: item.table.range,
    used,
    schemaColumns,
  })
  const relation: Relation = {
    key: alias.toLowerCase(),
    display: alias,
    nodeId,
    columns,
    known,
    tableName,
    outerNullable: false,
    used,
  }
  return { nodeId, relations: [relation] }
}

function findCte(
  scope: Scope | null,
  name: string,
): { readonly nodeId: string; readonly columns: readonly Resolved[] } | null {
  if (scope === null) return null
  return scope.ctes.get(name.toLowerCase()) ?? findCte(scope.outer, name)
}

function buildFromItem(ctx: Context, item: FromItem, scope: Scope, scopeName: string): FromResult {
  switch (item.type) {
    case 'table':
      return tableRelation(ctx, item, scope, scopeName)
    case 'subquery':
      return subqueryRelation(ctx, item, scope, scopeName)
    case 'function':
      return functionRelation(ctx, item, scopeName)
    case 'join':
      return joinRelation(ctx, item, scope, scopeName)
    default:
      return { nodeId: '', relations: [] }
  }
}

function subqueryRelation(
  ctx: Context,
  item: Extract<FromItem, { type: 'subquery' }>,
  scope: Scope,
  scopeName: string,
): FromResult {
  const alias = item.alias ?? 'subquery'
  const built = buildQuery(
    ctx,
    item.query,
    item.lateral ? scope : { relations: [], outer: scope, ctes: new Map() },
    alias,
  )
  const nodeId = addNode(ctx, {
    kind: 'subquery',
    label: alias,
    details: [],
    range: item.range,
    scope: scopeName,
    columns: built.columns.map((column) => ({
      name: column.name,
      dataType: column.dataType,
      used: false,
    })),
  })
  addEdge(ctx, built.nodeId, nodeId)
  const relation: Relation = {
    key: alias.toLowerCase(),
    display: alias,
    nodeId,
    columns: built.columns,
    known: built.known,
    tableName: null,
    outerNullable: false,
    used: new Set(),
  }
  return { nodeId, relations: [relation] }
}

function functionRelation(
  ctx: Context,
  item: Extract<FromItem, { type: 'function' }>,
  scopeName: string,
): FromResult {
  const alias = item.alias ?? (item.call.type === 'call' ? item.call.name : 'function')
  const nodeId = addNode(ctx, {
    kind: 'function',
    label: snippet(ctx, item.call.range, 60),
    details: [],
    range: item.range,
    scope: scopeName,
    columns: [],
  })
  const relation: Relation = {
    key: alias.toLowerCase(),
    display: alias,
    nodeId,
    columns: [],
    known: false,
    tableName: null,
    outerNullable: false,
    used: new Set(),
  }
  return { nodeId, relations: [relation] }
}

function joinRelation(
  ctx: Context,
  item: Extract<FromItem, { type: 'join' }>,
  scope: Scope,
  scopeName: string,
): FromResult {
  const left = buildFromItem(ctx, item.left, scope, scopeName)
  const right = buildFromItem(
    ctx,
    item.right,
    { relations: left.relations, outer: scope, ctes: new Map() },
    scopeName,
  )
  const leftRelations =
    item.joinType === 'RIGHT' || item.joinType === 'FULL'
      ? left.relations.map((relation) => ({ ...relation, outerNullable: true }))
      : left.relations
  const rightRelations =
    item.joinType === 'LEFT' || item.joinType === 'FULL'
      ? right.relations.map((relation) => ({ ...relation, outerNullable: true }))
      : right.relations
  const relations = [...leftRelations, ...rightRelations]
  const joinScope: Scope = { relations, outer: scope, ctes: new Map() }
  const typing: Typing = { ctx, scope: joinScope, aliases: null, lookups: new Map() }
  const label = `${item.natural ? 'NATURAL ' : ''}${item.joinType} JOIN`
  const details = joinDetails(ctx, item)
  if (item.on !== null) {
    typeOf(typing, item.on)
    collectParams(typing, item.on, null, snippet(ctx, item.on.range))
  }
  for (const name of item.using ?? []) {
    for (const relation of [...left.relations, ...right.relations]) relation.used.add(name)
  }
  const nodeId = addNode(ctx, {
    kind: 'join',
    label,
    details,
    range: item.on?.range ?? item.range,
    scope: scopeName,
    columns: [],
  })
  addEdge(ctx, left.nodeId, nodeId, item.joinType === 'RIGHT' ? 'optional' : null)
  addEdge(ctx, right.nodeId, nodeId, item.joinType === 'LEFT' ? 'optional' : null)
  return { nodeId, relations }
}

/** What a join is on, for its node: `ON ...`, `USING (...)`, or nothing. */
function joinDetails(ctx: Context, item: Extract<FromItem, { type: 'join' }>) {
  if (item.on !== null) return [`ON ${snippet(ctx, item.on.range)}`]
  return item.using === null ? [] : [`USING (${item.using.join(', ')})`]
}

function buildFrom(
  ctx: Context,
  items: readonly FromItem[],
  scope: Scope,
  scopeName: string,
): FromResult | null {
  const first = items[0]
  if (first === undefined) return null
  const results = items.map((item) => buildFromItem(ctx, item, scope, scopeName))
  const relations = results.flatMap((result) => result.relations)
  if (results.length === 1) return { nodeId: results[0]?.nodeId ?? '', relations }
  const nodeId = addNode(ctx, {
    kind: 'join',
    label: 'CROSS JOIN',
    details: [`${results.length} sources listed in FROM`],
    range: null,
    scope: scopeName,
    columns: [],
  })
  for (const result of results) addEdge(ctx, result.nodeId, nodeId)
  return { nodeId, relations }
}

// --- SELECT --------------------------------------------------------------------------------------------

type Built = {
  readonly nodeId: string
  readonly columns: readonly Resolved[]
  readonly known: boolean
}

/** The name a driver gives an unaliased select item. */
function outputName(ctx: Context, item: SelectItem): string {
  if (item.alias !== null) return item.alias
  const { expr } = item
  if (expr.type === 'column') return expr.name
  if (ctx.dialect === 'postgresql') {
    if (expr.type === 'call') return expr.name.toLowerCase().split('.').at(-1) ?? 'column'
    if (expr.type === 'cast') {
      return (
        expr.to
          .toLowerCase()
          .replace(/\(.*\)/u, '')
          .split(' ')[0] ?? 'column'
      )
    }
    if (expr.type === 'case') return 'case'
    if (expr.type === 'literal' && expr.kind === 'boolean') return 'bool'
    return '?column?'
  }
  return snippet(ctx, expr.range, 200)
}

function expandStar(
  ctx: Context,
  scope: Scope,
  expr: Extract<Expr, { type: 'star' }>,
): { readonly columns: readonly Resolved[]; readonly known: boolean } {
  const relations =
    expr.table === null
      ? scope.relations
      : [findRelation(scope, expr.table)].filter((relation) => relation !== null)
  if (expr.table !== null && relations.length === 0) {
    warn(ctx, `"${expr.table}" is not a table or alias in scope`, expr.range)
    return { columns: [], known: false }
  }
  const columns = relations.flatMap((relation) =>
    relation.columns.map((column) => {
      relation.used.add(column.name)
      return { ...column, nullable: relation.outerNullable ? true : column.nullable }
    }),
  )
  return { columns, known: relations.every((relation) => relation.known) }
}

/** The nodes in a query after the projection — DISTINCT, ORDER BY, LIMIT — are shared by SELECT and set operations. */
function buildTail(
  ctx: Context,
  query: Query,
  from: Built,
  scope: Scope,
  scopeName: string,
  aliases: ReadonlyMap<string, TypeInfo>,
): Built {
  const orderNode = (previous: string): string => {
    if (query.orderBy.length === 0) return previous
    const typing: Typing = { ctx, scope, aliases, lookups: new Map() }
    for (const item of query.orderBy) {
      typeOf(typing, item.expr)
      collectParams(typing, item.expr, null, snippet(ctx, item.range))
    }
    const range = orderRange(query.orderBy)
    const nodeId = addNode(ctx, {
      kind: 'sort',
      label: 'ORDER BY',
      details: query.orderBy.map(
        (item) =>
          `${snippet(ctx, item.expr.range, 60)}${item.direction === null ? '' : ` ${item.direction}`}`,
      ),
      range,
      scope: scopeName,
      columns: [],
    })
    addEdge(ctx, previous, nodeId)
    return nodeId
  }
  const limitNode = (previous: string): string => {
    if (query.limit === null && query.offset === null) return previous
    const typing: Typing = { ctx, scope, aliases, lookups: new Map() }
    const details = [
      ...(query.limit === null ? [] : [`LIMIT ${snippet(ctx, query.limit.range)}`]),
      ...(query.offset === null ? [] : [`OFFSET ${snippet(ctx, query.offset.range)}`]),
    ]
    if (query.limit !== null) {
      collectParams(
        typing,
        query.limit,
        numberType(ctx, false, []),
        `LIMIT ${snippet(ctx, query.limit.range)}`,
      )
    }
    if (query.offset !== null) {
      collectParams(
        typing,
        query.offset,
        numberType(ctx, false, []),
        `OFFSET ${snippet(ctx, query.offset.range)}`,
      )
    }
    const range = query.limit?.range ?? query.offset?.range ?? null
    const nodeId = addNode(ctx, {
      kind: 'limit',
      label: query.limit === null ? 'OFFSET' : 'LIMIT',
      details,
      range,
      scope: scopeName,
      columns: [],
    })
    addEdge(ctx, previous, nodeId)
    return nodeId
  }
  return { ...from, nodeId: limitNode(orderNode(from.nodeId)) }
}

function orderRange(items: readonly OrderItem[]): Range | null {
  const first = items[0]
  const last = items.at(-1)
  return first === undefined || last === undefined
    ? null
    : { start: first.range.start, end: last.range.end }
}

function selectRange(items: readonly SelectItem[]): Range | null {
  const first = items[0]
  const last = items.at(-1)
  return first === undefined || last === undefined
    ? null
    : { start: first.range.start, end: last.range.end }
}

function buildSelect(
  ctx: Context,
  core: SelectCore,
  outer: Scope,
  scopeName: string,
): {
  readonly built: Built
  readonly scope: Scope
  readonly aliases: ReadonlyMap<string, TypeInfo>
} {
  const from = buildFrom(ctx, core.from, outer, scopeName)
  const scope: Scope = {
    relations: from?.relations ?? [],
    outer: outer.outer === null && outer.relations.length === 0 ? outer.outer : outer,
    ctes: outer.ctes,
  }
  const chain = { current: from?.nodeId ?? null }
  const link = (nodeId: string) => {
    if (chain.current !== null) addEdge(ctx, chain.current, nodeId)
    chain.current = nodeId
  }

  if (core.where !== null) link(filterNode(ctx, scope, core.where, scopeName))

  if (isAggregated(core)) link(aggregateNode(ctx, scope, core, scopeName))

  // Select aliases are visible to ORDER BY (and, in SQLite / MySQL, to HAVING); they are typed
  // before HAVING so that both can read them.
  const projectId = nextId(ctx)
  const lookups = new Map(
    core.columns.flatMap((item) =>
      subqueriesOf(item.expr).map((query) => [query, projectId] as const),
    ),
  )
  const typing: Typing = { ctx, scope, aliases: null, lookups }
  const expanded = core.columns.flatMap(
    (item): { readonly resolved: Resolved; readonly known: boolean }[] => {
      if (item.expr.type === 'star') {
        const star = expandStar(ctx, scope, item.expr)
        return star.columns.map((column) => ({ resolved: column, known: star.known }))
      }
      const type = typeOf(typing, item.expr)
      collectParams(typing, item.expr, null, snippet(ctx, item.range, 60))
      return [
        {
          resolved: {
            ...type,
            name: outputName(ctx, item),
            expression: snippet(ctx, item.expr.range, 200),
          },
          known: true,
        },
      ]
    },
  )
  const columns = expanded.map((entry) => entry.resolved)
  const aliases = new Map(
    core.columns.flatMap((item, index) =>
      item.alias === null ? [] : [[item.alias.toLowerCase(), columns[index] ?? UNKNOWN] as const],
    ),
  )

  if (core.having !== null) {
    link(havingNode(ctx, scope, aliases, core.having, scopeName))
  }

  ctx.nodes.push({
    id: projectId,
    kind: 'project',
    label: core.distinct ? 'SELECT DISTINCT' : 'SELECT',
    details: projectDetails(columns),
    range: selectRange(core.columns),
    scope: scopeName,
    columns: columns.map((column) => ({
      name: column.name,
      dataType: column.dataType,
      used: true,
    })),
  })
  link(projectId)
  return {
    built: { nodeId: projectId, columns, known: expanded.every((entry) => entry.known) },
    scope,
    aliases,
  }
}

function filterNode(ctx: Context, scope: Scope, where: Expr, scopeName: string) {
  const nodeId = nextId(ctx)
  const typing: Typing = {
    ctx,
    scope,
    aliases: null,
    lookups: new Map(subqueriesOf(where).map((query) => [query, nodeId])),
  }
  const condition = typeOf(typing, where)
  collectParams(typing, where, null, snippet(ctx, where.range))
  ctx.nodes.push({
    id: nodeId,
    kind: 'filter',
    label: 'WHERE',
    details: [snippet(ctx, where.range)],
    range: where.range,
    scope: scopeName,
    columns: [],
  })
  if (
    condition.tsType !== 'unknown' &&
    condition.tsType !== 'boolean' &&
    condition.tsType !== 'number' &&
    ctx.dialect === 'postgresql'
  ) {
    warn(ctx, `WHERE expects a boolean, this condition is ${condition.tsType}`, where.range)
  }
  return nodeId
}

function isAggregated(core: SelectCore) {
  return (
    core.groupBy.length > 0 ||
    core.having !== null ||
    core.columns.some((item) => hasAggregate(item.expr))
  )
}

function aggregateNode(ctx: Context, scope: Scope, core: SelectCore, scopeName: string) {
  const typing: Typing = { ctx, scope, aliases: null, lookups: new Map() }
  for (const key of core.groupBy) {
    typeOf(typing, key)
    collectParams(typing, key, null, snippet(ctx, key.range))
  }
  const aggregates = core.columns
    .flatMap((item) => aggregateCalls(item.expr))
    .map((call) => snippet(ctx, call.range, 60))
  const details = [
    ...(core.groupBy.length === 0
      ? ['whole result as one group']
      : [`BY ${core.groupBy.map((key) => snippet(ctx, key.range, 60)).join(', ')}`]),
    ...aggregates,
  ]
  const range =
    core.groupBy.length === 0
      ? null
      : { start: core.groupBy[0]?.range.start ?? 0, end: core.groupBy.at(-1)?.range.end ?? 0 }
  return addNode(ctx, {
    kind: 'aggregate',
    label: 'GROUP BY',
    details,
    range,
    scope: scopeName,
    columns: [],
  })
}

function havingNode(
  ctx: Context,
  scope: Scope,
  aliases: ReadonlyMap<string, TypeInfo>,
  having: Expr,
  scopeName: string,
) {
  const havingId = nextId(ctx)
  const havingTyping: Typing = {
    ctx,
    scope,
    aliases,
    lookups: new Map(subqueriesOf(having).map((query) => [query, havingId])),
  }
  typeOf(havingTyping, having)
  collectParams(havingTyping, having, null, snippet(ctx, having.range))
  ctx.nodes.push({
    id: havingId,
    kind: 'having',
    label: 'HAVING',
    details: [snippet(ctx, having.range)],
    range: having.range,
    scope: scopeName,
    columns: [],
  })
  return havingId
}

/** The output columns, for the node: the first twelve and how many more. */
function projectDetails(columns: readonly Resolved[]) {
  return columns.length > 12
    ? [...columns.slice(0, 12).map((column) => column.name), `… ${columns.length - 12} more`]
    : columns.map((column) => column.name)
}

function aggregateCalls(expr: Expr): readonly Extract<Expr, { type: 'call' }>[] {
  if (expr.type === 'call' && isAggregateCall(expr)) return [expr]
  return childExpressions(expr).flatMap((child) => aggregateCalls(child))
}

function buildBody(
  ctx: Context,
  body: QueryBody,
  scope: Scope,
  scopeName: string,
): {
  readonly built: Built
  readonly scope: Scope
  readonly aliases: ReadonlyMap<string, TypeInfo>
} {
  switch (body.type) {
    case 'select':
      return buildSelect(ctx, body, scope, scopeName)
    case 'setop': {
      const left = buildBody(ctx, body.left, scope, scopeName)
      const right = buildBody(ctx, body.right, scope, scopeName)
      const columns = left.built.columns.map((column, index) => {
        const other = right.built.columns[index]
        return other === undefined
          ? column
          : { ...column, nullable: nullableOr(column, other), sources: sourcesOf(column, other) }
      })
      if (
        left.built.known &&
        right.built.known &&
        left.built.columns.length !== right.built.columns.length
      ) {
        warn(
          ctx,
          `${body.op}: the left side has ${left.built.columns.length} columns, the right side ${right.built.columns.length}`,
          body.range,
        )
      }
      const nodeId = addNode(ctx, {
        kind: 'union',
        label: `${body.op}${body.all ? ' ALL' : ''}`,
        details: [],
        range: null,
        scope: scopeName,
        columns: columns.map((column) => ({
          name: column.name,
          dataType: column.dataType,
          used: true,
        })),
      })
      addEdge(ctx, left.built.nodeId, nodeId)
      addEdge(ctx, right.built.nodeId, nodeId)
      return {
        built: { nodeId, columns, known: left.built.known && right.built.known },
        scope: left.scope,
        aliases: left.aliases,
      }
    }
    case 'values': {
      const typing: Typing = { ctx, scope, aliases: null, lookups: new Map() }
      const first = body.rows[0] ?? []
      const columns: Resolved[] = first.map((expr, index) => {
        const types = body.rows
          .map((row) => row[index])
          .filter((cell) => cell !== undefined)
          .map((cell) => typeOf(typing, cell))
        const typed =
          types.find((type) => type.tsType !== 'null' && type.tsType !== 'unknown') ??
          types[0] ??
          UNKNOWN
        return {
          dataType: typed.dataType,
          tsType: typed.tsType,
          sources: typed.sources,
          nullable: nullableOr(...types),
          name: `column${index + 1}`,
          expression: snippet(ctx, expr.range, 60),
        }
      })
      for (const row of body.rows) {
        for (const cell of row) collectParams(typing, cell, null, 'VALUES')
      }
      const nodeId = addNode(ctx, {
        kind: 'values',
        label: 'VALUES',
        details: [`${body.rows.length} ${body.rows.length === 1 ? 'row' : 'rows'}`],
        range: body.range,
        scope: scopeName,
        columns: columns.map((column) => ({
          name: column.name,
          dataType: column.dataType,
          used: true,
        })),
      })
      return { built: { nodeId, columns, known: true }, scope, aliases: new Map() }
    }
    default:
      return { built: { nodeId: '', columns: [], known: false }, scope, aliases: new Map() }
  }
}

function buildCtes(ctx: Context, ctes: readonly Cte[], recursive: boolean, scope: Scope): Scope {
  const registered = new Map(scope.ctes)
  for (const cte of ctes) {
    const scopeName = cte.name
    const inner: Scope = { relations: [], outer: scope.outer, ctes: registered }
    if (recursive) {
      // The anchor's columns are unknown until the CTE is built; a self-reference reads an open relation.
      registered.set(cte.name.toLowerCase(), { nodeId: '', columns: [] })
    }
    const placeholder = recursive ? nextId(ctx) : null
    if (placeholder !== null) {
      registered.set(cte.name.toLowerCase(), { nodeId: placeholder, columns: [] })
    }
    const built = buildQuery(ctx, cte.query, inner, scopeName)
    const columns =
      cte.columns === null
        ? built.columns
        : built.columns.map((column, index) => ({
            ...column,
            name: cte.columns?.[index] ?? column.name,
          }))
    const node = {
      kind: 'cte' as const,
      label: `WITH ${cte.name}`,
      details: [],
      range: cte.range,
      scope: scopeName,
      columns: columns.map((column) => ({
        name: column.name,
        dataType: column.dataType,
        used: false,
      })),
    }
    const nodeId = placeholder ?? addNode(ctx, node)
    if (placeholder !== null) ctx.nodes.push({ id: placeholder, ...node })
    addEdge(ctx, built.nodeId, nodeId)
    registered.set(cte.name.toLowerCase(), { nodeId, columns })
  }
  return { ...scope, ctes: registered }
}

/** A whole query: its CTEs, its body and the sort / limit tail; returns the node the result comes out of. */
function buildQuery(ctx: Context, query: Query, scope: Scope, scopeName: string): Built {
  const withCtes =
    query.ctes.length === 0 ? scope : buildCtes(ctx, query.ctes, query.recursive, scope)
  const { built, scope: bodyScope, aliases } = buildBody(ctx, query.body, withCtes, scopeName)
  return buildTail(ctx, query, built, bodyScope, scopeName, aliases)
}

// --- DML ---------------------------------------------------------------------------------------------------

function targetRelation(
  ctx: Context,
  table: TableName,
  alias: string | null,
  range: Range,
  scope: Scope,
  scopeName: string,
) {
  return tableRelation(ctx, { type: 'table', table, alias, range }, scope, scopeName)
}

function buildReturning(
  ctx: Context,
  items: readonly SelectItem[] | null,
  previous: string,
  scope: Scope,
  scopeName: string,
): readonly Resolved[] {
  if (items === null) return []
  const nodeId = nextId(ctx)
  const typing: Typing = { ctx, scope, aliases: null, lookups: new Map() }
  const columns = items.flatMap((item): Resolved[] => {
    if (item.expr.type === 'star') return [...expandStar(ctx, scope, item.expr).columns]
    const type = typeOf(typing, item.expr)
    return [
      { ...type, name: outputName(ctx, item), expression: snippet(ctx, item.expr.range, 200) },
    ]
  })
  ctx.nodes.push({
    id: nodeId,
    kind: 'returning',
    label: 'RETURNING',
    details: columns.map((column) => column.name),
    range: selectRange(items),
    scope: scopeName,
    columns: columns.map((column) => ({
      name: column.name,
      dataType: column.dataType,
      used: true,
    })),
  })
  addEdge(ctx, previous, nodeId)
  return columns
}

function buildInsert(
  ctx: Context,
  statement: Extract<Statement, { type: 'insert' }>,
): readonly Resolved[] {
  const root: Scope = { relations: [], outer: null, ctes: new Map() }
  const scope = statement.ctes.length === 0 ? root : buildCtes(ctx, statement.ctes, false, root)
  const table = lookupTable(ctx, statement.table)
  // The table's columns by name, case aside; the first of a name where two share one.
  const columnByName = new Map(
    (table?.columns ?? []).toReversed().map((column) => [column.name.toLowerCase(), column]),
  )
  const targetColumns: readonly SchemaColumn[] =
    statement.columns === null
      ? (table?.columns ?? [])
      : statement.columns.map(
          (name) =>
            columnByName.get(name.toLowerCase()) ?? {
              name,
              dataType: '',
              nullable: true,
            },
        )
  if (table !== null && statement.columns !== null) {
    for (const name of statement.columns) {
      if (!columnByName.has(name.toLowerCase())) {
        warn(ctx, `"${table.name}" has no column "${name}"`, statement.range)
      }
    }
  }
  const expectedTypes = targetColumns.map((column) =>
    column.dataType === '' ? null : typeOfColumn(ctx, column),
  )
  const insertScope: Scope = { relations: [], outer: null, ctes: scope.ctes }
  const typing: Typing = { ctx, scope: insertScope, aliases: null, lookups: new Map() }
  const sourceId = (() => {
    if (statement.source.type === 'values') {
      for (const row of statement.source.rows) {
        if (table !== null && row.length !== targetColumns.length && targetColumns.length > 0) {
          warn(
            ctx,
            `${row.length} values for ${targetColumns.length} columns`,
            statement.source.range,
          )
        }
        for (const [index, cell] of row.entries()) {
          const column = targetColumns[index]
          collectParams(
            typing,
            cell,
            expectedTypes[index] ?? null,
            column === undefined ? 'VALUES' : `${statement.table.name}.${column.name}`,
          )
        }
      }
      return addNode(ctx, {
        kind: 'values',
        label: 'VALUES',
        details: [
          `${statement.source.rows.length} ${statement.source.rows.length === 1 ? 'row' : 'rows'}`,
        ],
        range: statement.source.range,
        scope: 'main',
        columns: targetColumns.map((column) => ({
          name: column.name,
          dataType: column.dataType === '' ? null : column.dataType,
          used: true,
        })),
      })
    }
    if (statement.source.type === 'query') {
      const built = buildQuery(ctx, statement.source.query, insertScope, 'main')
      if (
        table !== null &&
        built.known &&
        built.columns.length !== targetColumns.length &&
        targetColumns.length > 0
      ) {
        warn(
          ctx,
          `The query yields ${built.columns.length} columns for ${targetColumns.length} target columns`,
          statement.source.range,
        )
      }
      return built.nodeId
    }
    return addNode(ctx, {
      kind: 'values',
      label: 'DEFAULT VALUES',
      details: [],
      range: statement.source.range,
      scope: 'main',
      columns: [],
    })
  })()
  const target = targetRelation(
    ctx,
    statement.table,
    statement.alias,
    statement.table.range,
    scope,
    'main',
  )
  const insertId = addNode(ctx, {
    kind: 'insert',
    label: `INSERT INTO ${statement.table.name}`,
    details: [
      ...(statement.columns === null ? [] : [`(${statement.columns.join(', ')})`]),
      ...(statement.onConflict === null ? [] : [snippet(ctx, statement.onConflict, 80)]),
    ],
    range: statement.range,
    scope: 'main',
    columns: [],
  })
  addEdge(ctx, sourceId, insertId)
  addEdge(ctx, target.nodeId, insertId, 'target')
  for (const column of targetColumns) {
    for (const relation of target.relations) relation.used.add(column.name)
  }
  return buildReturning(
    ctx,
    statement.returning,
    insertId,
    { relations: target.relations, outer: null, ctes: scope.ctes },
    'main',
  )
}

function buildUpdate(
  ctx: Context,
  statement: Extract<Statement, { type: 'update' }>,
): readonly Resolved[] {
  const root: Scope = { relations: [], outer: null, ctes: new Map() }
  const scope = statement.ctes.length === 0 ? root : buildCtes(ctx, statement.ctes, false, root)
  const target = targetRelation(
    ctx,
    statement.table,
    statement.alias,
    statement.table.range,
    scope,
    'main',
  )
  const from = buildFrom(
    ctx,
    statement.from,
    { relations: target.relations, outer: null, ctes: scope.ctes },
    'main',
  )
  const relations = [...target.relations, ...(from?.relations ?? [])]
  const rowScope: Scope = { relations, outer: null, ctes: scope.ctes }
  const chain = { current: target.nodeId }
  if (from !== null) {
    const joinId = addNode(ctx, {
      kind: 'join',
      label: 'JOIN',
      details: ['FROM'],
      range: null,
      scope: 'main',
      columns: [],
    })
    addEdge(ctx, target.nodeId, joinId)
    addEdge(ctx, from.nodeId, joinId)
    chain.current = joinId
  }
  if (statement.where !== null) {
    const nodeId = nextId(ctx)
    const typing: Typing = {
      ctx,
      scope: rowScope,
      aliases: null,
      lookups: new Map(subqueriesOf(statement.where).map((query) => [query, nodeId])),
    }
    typeOf(typing, statement.where)
    collectParams(typing, statement.where, null, snippet(ctx, statement.where.range))
    ctx.nodes.push({
      id: nodeId,
      kind: 'filter',
      label: 'WHERE',
      details: [snippet(ctx, statement.where.range)],
      range: statement.where.range,
      scope: 'main',
      columns: [],
    })
    addEdge(ctx, chain.current, nodeId)
    chain.current = nodeId
  } else {
    warn(ctx, 'UPDATE without WHERE changes every row', statement.range)
  }
  const updateId = nextId(ctx)
  const typing: Typing = {
    ctx,
    scope: rowScope,
    aliases: null,
    lookups: new Map(
      statement.set.flatMap((item) =>
        subqueriesOf(item.value).map((query) => [query, updateId] as const),
      ),
    ),
  }
  const targetTable = target.relations[0]
  for (const item of statement.set) {
    const column = targetTable === undefined ? null : columnOf(targetTable, item.column)
    if (targetTable?.known === true && column === null) {
      warn(ctx, `"${targetTable.display}" has no column "${item.column}"`, item.range)
    }
    targetTable?.used.add(item.column)
    if (item.value.type !== 'raw') {
      typeOf(typing, item.value)
      collectParams(
        typing,
        item.value,
        column === null ? null : { ...column, sources: [] },
        `SET ${snippet(ctx, item.range, 60)}`,
      )
    }
  }
  ctx.nodes.push({
    id: updateId,
    kind: 'update',
    label: `UPDATE ${statement.table.name}`,
    details: statement.set.map((item) => snippet(ctx, item.range, 60)),
    range: statement.range,
    scope: 'main',
    columns: [],
  })
  addEdge(ctx, chain.current, updateId)
  return buildReturning(ctx, statement.returning, updateId, rowScope, 'main')
}

function buildDelete(
  ctx: Context,
  statement: Extract<Statement, { type: 'delete' }>,
): readonly Resolved[] {
  const root: Scope = { relations: [], outer: null, ctes: new Map() }
  const scope = statement.ctes.length === 0 ? root : buildCtes(ctx, statement.ctes, false, root)
  const target = targetRelation(
    ctx,
    statement.table,
    statement.alias,
    statement.table.range,
    scope,
    'main',
  )
  const using = buildFrom(
    ctx,
    statement.using,
    { relations: target.relations, outer: null, ctes: scope.ctes },
    'main',
  )
  const relations = [...target.relations, ...(using?.relations ?? [])]
  const rowScope: Scope = { relations, outer: null, ctes: scope.ctes }
  const chain = { current: target.nodeId }
  if (using !== null) {
    const joinId = addNode(ctx, {
      kind: 'join',
      label: 'JOIN',
      details: ['USING'],
      range: null,
      scope: 'main',
      columns: [],
    })
    addEdge(ctx, target.nodeId, joinId)
    addEdge(ctx, using.nodeId, joinId)
    chain.current = joinId
  }
  if (statement.where !== null) {
    const nodeId = nextId(ctx)
    const typing: Typing = {
      ctx,
      scope: rowScope,
      aliases: null,
      lookups: new Map(subqueriesOf(statement.where).map((query) => [query, nodeId])),
    }
    typeOf(typing, statement.where)
    collectParams(typing, statement.where, null, snippet(ctx, statement.where.range))
    ctx.nodes.push({
      id: nodeId,
      kind: 'filter',
      label: 'WHERE',
      details: [snippet(ctx, statement.where.range)],
      range: statement.where.range,
      scope: 'main',
      columns: [],
    })
    addEdge(ctx, chain.current, nodeId)
    chain.current = nodeId
  } else {
    warn(ctx, 'DELETE without WHERE removes every row', statement.range)
  }
  const deleteId = addNode(ctx, {
    kind: 'delete',
    label: `DELETE FROM ${statement.table.name}`,
    details: [],
    range: statement.range,
    scope: 'main',
    columns: [],
  })
  addEdge(ctx, chain.current, deleteId)
  return buildReturning(ctx, statement.returning, deleteId, rowScope, 'main')
}

// --- output ----------------------------------------------------------------------------------------------------

function tsUnion(type: TypeInfo) {
  const base = type.tsType === 'null' ? 'null' : type.tsType
  if (type.nullable === true && base !== 'null' && base !== 'unknown') return `${base} | null`
  return base
}

function rowTypeOf(columns: readonly Resolved[], kind: StatementKind) {
  if (columns.length === 0) return kind === 'select' ? '{}' : 'never'
  return `{ ${columns.map((column) => `${/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(column.name) ? column.name : JSON.stringify(column.name)}: ${tsUnion(column)}`).join('; ')} }`
}

/** Placeholders in the order a driver binds them: positional as written, `$n` by number, named by first appearance. */
function orderParams(ctx: Context): readonly Parameter[] {
  const numbered = ctx.params.every((param) => /^\$\d+$/u.test(param.placeholder))
  const named =
    ctx.params.length > 0 && ctx.params.every((param) => /^[:@$][A-Za-z_]/u.test(param.placeholder))
  const sorted = [...ctx.params].toSorted((a, b) => a.range.start - b.range.start)
  if (numbered) {
    const byIndex = new Map<number, (typeof sorted)[number]>()
    for (const param of sorted) {
      const index = Number(param.placeholder.slice(1))
      const existing = byIndex.get(index)
      if (
        existing === undefined ||
        (existing.type.tsType === 'unknown' && param.type.tsType !== 'unknown')
      ) {
        byIndex.set(index, param)
      }
    }
    return [...byIndex.entries()]
      .toSorted((a, b) => a[0] - b[0])
      .map(([index, param]) => ({
        index,
        placeholder: param.placeholder,
        dataType: param.type.dataType,
        tsType: param.type.tsType,
        nullable: param.type.nullable,
        context: param.context,
      }))
  }
  if (named) {
    const byName = new Map<string, (typeof sorted)[number]>()
    for (const param of sorted) {
      const existing = byName.get(param.placeholder)
      if (
        existing === undefined ||
        (existing.type.tsType === 'unknown' && param.type.tsType !== 'unknown')
      ) {
        byName.set(param.placeholder, param)
      }
    }
    return [...byName.values()].map((param, index) => ({
      index: index + 1,
      placeholder: param.placeholder,
      dataType: param.type.dataType,
      tsType: param.type.tsType,
      nullable: param.type.nullable,
      context: param.context,
    }))
  }
  return sorted.map((param, index) => ({
    index: index + 1,
    placeholder: param.placeholder,
    dataType: param.type.dataType,
    tsType: param.type.tsType,
    nullable: param.type.nullable,
    context: param.context,
  }))
}

function paramsTypeOf(params: readonly Parameter[]) {
  if (params.length === 0) return '[]'
  const named = params.every((param) => /^[:@$][A-Za-z_]/u.test(param.placeholder))
  const entry = (param: Parameter) =>
    tsUnion({
      dataType: param.dataType,
      tsType: param.tsType,
      nullable: param.nullable,
      sources: [],
    })
  if (named) {
    return `{ ${params.map((param) => `${param.placeholder.slice(1)}: ${entry(param)}`).join('; ')} }`
  }
  return `[${params.map((param) => entry(param)).join(', ')}]`
}

function finish(
  ctx: Context,
  kind: StatementKind,
  range: Range,
  columns: readonly Resolved[],
): StatementAnalysis {
  const parameters = orderParams(ctx)
  const refByNode = new Map(ctx.refs.toReversed().map((ref) => [ref.nodeId, ref]))
  const nodes = ctx.nodes.map((node) => {
    const ref = refByNode.get(node.id)
    if (ref === undefined) return node
    const used = new Set([...ref.used].map((name) => name.toLowerCase()))
    return {
      ...node,
      columns: node.columns.map((column) => ({
        ...column,
        used: used.has(column.name.toLowerCase()),
      })),
    }
  })
  return {
    kind,
    text: ctx.text.slice(range.start, range.end),
    range,
    nodes,
    edges: ctx.edges,
    tables: ctx.refs.map((ref) => ({
      nodeId: ref.nodeId,
      name: ref.name,
      alias: ref.alias,
      scope: ref.scope,
      known: ref.known,
      columnsUsed: [...ref.used].filter(
        (name, index, all) =>
          all.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === index,
      ),
      range: ref.range,
    })),
    columns: columns.map((column) => ({
      name: column.name,
      expression: column.expression,
      dataType: column.dataType,
      tsType: column.tsType,
      nullable: column.nullable,
      sources: column.sources,
    })),
    parameters,
    diagnostics: ctx.diagnostics,
    rowType: rowTypeOf(columns, kind),
    paramsType: paramsTypeOf(parameters),
  }
}

function makeContext(
  text: string,
  schema: AnalysisSchema,
  tables: ReadonlyMap<string, SchemaTable>,
): Context {
  return {
    dialect: schema.dialect,
    text,
    tables,
    nodes: [],
    edges: [],
    refs: [],
    diagnostics: [],
    params: [],
    counter: 0,
  }
}

function analyzeStatement(
  text: string,
  statement: Statement,
  schema: AnalysisSchema,
  tables: ReadonlyMap<string, SchemaTable>,
): StatementAnalysis {
  const ctx = makeContext(text, schema, tables)
  switch (statement.type) {
    case 'select': {
      const built = buildQuery(
        ctx,
        statement.query,
        { relations: [], outer: null, ctes: new Map() },
        'main',
      )
      return finish(ctx, 'select', statement.range, built.columns)
    }
    case 'insert':
      return finish(ctx, 'insert', statement.range, buildInsert(ctx, statement))
    case 'update':
      return finish(ctx, 'update', statement.range, buildUpdate(ctx, statement))
    case 'delete':
      return finish(ctx, 'delete', statement.range, buildDelete(ctx, statement))
    case 'other':
      warn(
        ctx,
        `${statement.keyword} statements are run as written; only SELECT, INSERT, UPDATE and DELETE are drawn`,
        statement.range,
        'info',
      )
      return finish(ctx, 'other', statement.range, [])
    case 'invalid':
      warn(
        ctx,
        statement.message,
        { start: statement.offset, end: Math.min(statement.offset + 1, text.length) },
        'error',
      )
      return finish(ctx, 'invalid', statement.range, [])
    default:
      return finish(ctx, 'other', { start: 0, end: text.length }, [])
  }
}

/** Every statement of the text, analyzed against the schema. */
export function analyze(text: string, schema: AnalysisSchema): Analysis {
  const statements = parseStatements(text)
  // The tables by lowercased name, read once for every statement of the text.
  const tables = new Map(schema.tables.map((table) => [table.name.toLowerCase(), table]))
  return {
    statements: statements.map((statement) => analyzeStatement(text, statement, schema, tables)),
  }
}
