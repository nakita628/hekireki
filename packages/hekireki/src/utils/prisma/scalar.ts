import type { DMMF } from '@prisma/generator-helper'

// The scalar types of Prisma, by what their values are.

/** Whether a type holds whole numbers: `Int`, or the 64-bit `BigInt`. */
export function isIntegerType(type: string) {
  return type === 'Int' || type === 'BigInt'
}

/** Whether a field is one DateTime, and not a list of them. */
export function isDateTime(field: DMMF.Field) {
  return field.kind === 'scalar' && field.type === 'DateTime' && !field.isList
}
