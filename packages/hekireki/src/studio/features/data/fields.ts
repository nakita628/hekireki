import type { DataField, FieldInput } from 'er-data-react'

import { scalarFieldsOf } from '../../../utils/prisma/model.js'

type Field = {
  readonly name: string
  readonly kind: 'scalar' | 'object' | 'enum' | 'unsupported'
  readonly type: string
  readonly isList: boolean
  readonly isRequired: boolean
  readonly isId: boolean
  readonly isForeignKey: boolean
  readonly default: string | null
  readonly documentation: string | null
}

/** How each Prisma scalar is typed in; every other one (a date, JSON, bytes, a decimal) is text. */
const INPUTS = { Int: 'integer', BigInt: 'integer', Float: 'number', Boolean: 'boolean' } as const

function isTyped(type: string): type is keyof typeof INPUTS {
  return Object.hasOwn(INPUTS, type)
}

/** A list is typed in as its text, whatever it holds: the database reads it. */
function inputOf(field: Field): FieldInput {
  if (field.isList) return 'text'
  if (field.kind === 'enum') return 'enum'
  return isTyped(field.type) ? INPUTS[field.type] : 'text'
}

/** One column; `options` are the values of its enum, when it is one. */
function dataField(
  field: Field,
  key: ReadonlySet<string>,
  options: ReadonlyMap<string, readonly string[]>,
): DataField {
  const input = inputOf(field)
  const column: DataField = {
    name: field.name,
    input,
    isRequired: field.isRequired,
    isId: field.isId || key.has(field.name),
    isGenerated: field.default !== null,
    isForeignKey: field.isForeignKey,
    documentation: field.documentation,
  }
  return input === 'enum' ? { ...column, options: options.get(field.type) ?? [] } : column
}

/**
 * The columns of a model as er-data-react's grid edits them: every field the table stores (a
 * relation field is none), typed in by its Prisma type, the columns of a `@@id` marked as the key
 * with the `@id` ones, and a column with a default left to the database when it is left out.
 *
 * @param model - the model, with the fields of its block-level key
 * @param enums - the schema's enums, for the values an enum column takes
 */
export function dataFields(
  model: { readonly fields: readonly Field[]; readonly primaryKey: readonly string[] | null },
  enums: readonly {
    readonly name: string
    readonly values: readonly { readonly name: string }[]
  }[],
): readonly DataField[] {
  const key = new Set(model.primaryKey)
  const options = new Map(
    enums.map((value) => [value.name, value.values.map(({ name }) => name)] as const),
  )
  return scalarFieldsOf(model).map((field) => dataField(field, key, options))
}
