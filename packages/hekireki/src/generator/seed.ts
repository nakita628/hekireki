import type { DMMF } from '@prisma/generator-helper'

import { tsString } from '../utils/literal/typescript.js'
import { uniqueSets } from '../utils/prisma/key.js'
import { isForeignKeyField } from '../utils/prisma/relation.js'

/** One field as a value (`kind: 'scalar'`) or as a type (`readonly kind: 'scalar'`). */
function fieldEntry(field: DMMF.Field, declaration: boolean) {
  const key = declaration ? 'readonly ' : ''
  const list = declaration ? 'readonly ' : ''
  const owning = isForeignKeyField(field)
    ? `; ${key}relationFromFields: ${list}[${field.relationFromFields.map((name) => tsString(name)).join(', ')}]`
    : ''
  const relation =
    field.kind === 'object' && field.relationName !== undefined
      ? `; ${key}relationName: ${tsString(field.relationName)}${owning}`
      : ''
  const hasDefault = field.hasDefaultValue || field.isUpdatedAt === true
  return `{ ${key}name: ${tsString(field.name)}; ${key}kind: '${field.kind}'; ${key}type: ${tsString(field.type)}; ${key}isList: ${String(field.isList)}; ${key}isRequired: ${String(field.isRequired)}; ${key}hasDefault: ${String(hasDefault)}${relation} }`.replaceAll(
    declaration ? /(?!)/gu : /; /gu,
    ', ',
  )
}

function modelEntries(datamodel: DMMF.Datamodel, declaration: boolean) {
  const key = declaration ? 'readonly ' : ''
  const list = declaration ? 'readonly ' : ''
  const sep = declaration ? ';' : ','
  return datamodel.models
    .map((model) => {
      const uniques = uniqueSets(model)
        .map((set) => `${list}[${set.map((name) => tsString(name)).join(', ')}]`)
        .join(', ')
      return `{ ${key}name: ${tsString(model.name)}${sep} ${key}fields: ${list}[${model.fields.map((field) => fieldEntry(field, declaration)).join(', ')}]${sep} ${key}uniques: ${list}[${uniques}] }`
    })
    .join(', ')
}

function enumEntries(datamodel: DMMF.Datamodel, declaration: boolean) {
  const key = declaration ? 'readonly ' : ''
  const list = declaration ? 'readonly ' : ''
  return datamodel.enums
    .map(
      (declared) =>
        `{ ${key}name: ${tsString(declared.name)}${declaration ? ';' : ','} ${key}values: ${list}[${declared.values.map((value) => tsString(value.name)).join(', ')}] }`,
    )
    .join(', ')
}

/**
 * The schema module `hekireki-seed` writes: the models, fields, unique keys and enums as one
 * `defineSchema` literal, so `defineConfig(schema, { ... })` in hekireki.config.ts is checked
 * against them. One TypeScript file: `hekireki seed` runs the config as TypeScript and resolves
 * `import { schema } from './generated/seed/schema'` to it.
 */
export function seedSchemaCode(datamodel: DMMF.Datamodel) {
  return `import { defineSchema } from 'hekireki'

export const schema = defineSchema({
  models: [${modelEntries(datamodel, false)}],
  enums: [${enumEntries(datamodel, false)}],
})
`
}
