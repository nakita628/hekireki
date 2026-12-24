import { docBlockLines, makeValidationExtractor } from '../utils/annotation/index.js'
import { quotedList } from '../utils/literal/quoted.js'
import { schemaFromFields, validationSchemas } from './validation-schema.js'

export function makeEffectInfer(modelName: string) {
  return `export type ${modelName} = typeof ${modelName}Schema.Type`
}

export function makeEffectSchema(modelName: string, fields: string) {
  return `export const ${modelName}Schema = Schema.Struct({\n${fields}\n})`
}

export function makeEffectProperties(
  fields: readonly {
    readonly documentation: string
    readonly modelName: string
    readonly fieldName: string
    readonly validation: string | null
    readonly isRequired: boolean
    readonly comment?: string
  }[],
) {
  return fields
    .map((field) =>
      [
        ...docBlockLines(field.comment, '  '),
        `  ${field.fieldName}: ${field.validation ?? 'Schema.Unknown'},`,
      ].join('\n'),
    )
    .join('\n')
}

export function makeEffectEnumExpression(values: readonly string[]) {
  return `Schema.Literal(${quotedList(values, "'")})`
}

function makeEffectListExpression(element: string) {
  return `Schema.Array(${element})`
}

export const PRISMA_TO_EFFECT: { [k: string]: string } = {
  String: 'Schema.String',
  Int: 'Schema.Number',
  Float: 'Schema.Number',
  Boolean: 'Schema.Boolean',
  DateTime: 'Schema.Date',
  BigInt: 'Schema.BigIntFromSelf',
  Decimal: 'Schema.Number',
  Json: 'Schema.Unknown',
  Bytes: 'Schema.Unknown',
}

export function makeEffectSchemas(
  modelFields: readonly {
    readonly documentation: string
    readonly modelName: string
    readonly fieldName: string
    readonly validation: string | null
    readonly isRequired: boolean
    readonly comment?: string
  }[],
) {
  return schemaFromFields(modelFields, makeEffectSchema, makeEffectProperties)
}

export function makeEffectRelations(
  model: { readonly name: string },
  relProps: readonly {
    readonly key: string
    readonly targetModel: string
    readonly isMany: boolean
  }[],
  options?: { readonly includeType?: boolean },
) {
  if (relProps.length === 0) return null
  const base = `...${model.name}Schema.fields,`
  const rels = relProps
    .map(
      (r) =>
        `${r.key}:${r.isMany ? `Schema.Array(${r.targetModel}Schema)` : `${r.targetModel}Schema`},`,
    )
    .join('')
  const typeLine =
    options?.includeType === true
      ? `\n\nexport type ${model.name}Relations = typeof ${model.name}RelationsSchema.Type`
      : ''
  return `export const ${model.name}RelationsSchema = Schema.Struct({${base}${rels}})${typeLine}`
}

export function effectSchemaCode(
  models: readonly {
    readonly name: string
    readonly documentation?: string
    readonly fields: readonly {
      readonly name: string
      readonly type: string
      readonly kind: string
      readonly documentation?: string
      readonly isRequired: boolean
      readonly isList: boolean
    }[]
  }[],
  type: boolean,
  enums?: readonly {
    readonly name: string
    readonly values: readonly { readonly name: string }[]
  }[],
) {
  return validationSchemas(models, type, {
    importStatement: `import { Schema } from 'effect'`,
    annotationPrefix: '@e.',
    extractValidation: makeValidationExtractor('@e.'),
    inferType: makeEffectInfer,
    schemas: makeEffectSchemas,
    typeMapping: PRISMA_TO_EFFECT,
    ...(enums === undefined ? {} : { enums }),
    formatEnum: makeEffectEnumExpression,
    wrapList: makeEffectListExpression,
  })
}
