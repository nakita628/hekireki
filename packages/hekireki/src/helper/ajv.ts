import { docBlockLines, makeValidationExtractor } from '../utils/annotation/index.js'
import { quotedList } from '../utils/literal/quoted.js'
import { validationSchemas } from './validation-schema.js'

export function makeAjvInfer(modelName: string) {
  return `export type ${modelName} = FromSchema<typeof ${modelName}Schema>`
}

export function makeAjvEnumExpression(values: readonly string[]) {
  return `{ enum: [${quotedList(values, "'")}] as const }`
}

function makeAjvListExpression(element: string) {
  return `{ type: 'array' as const, items: ${element} }`
}

export const PRISMA_TO_AJV: { [k: string]: string } = {
  String: "{ type: 'string' as const }",
  Int: "{ type: 'integer' as const }",
  Float: "{ type: 'number' as const }",
  Boolean: "{ type: 'boolean' as const }",
  DateTime: "{ type: 'string' as const, format: 'date-time' as const }",
  BigInt: "{ type: 'integer' as const }",
  Decimal: "{ type: 'number' as const }",
  Json: '{}',
  Bytes: "{ type: 'string' as const }",
}

export function makeAjvSchemas(
  modelFields: readonly {
    readonly documentation: string
    readonly modelName: string
    readonly fieldName: string
    readonly validation: string | null
    readonly isRequired: boolean
    readonly comment?: string
  }[],
  objectType?: 'strict' | 'loose',
) {
  const modelName = modelFields[0]?.modelName ?? ''
  const properties = modelFields
    .map((field) =>
      [
        ...docBlockLines(field.comment, '    '),
        `    ${field.fieldName}: ${field.validation ?? "{ type: 'unknown' as const }"},`,
      ].join('\n'),
    )
    .join('\n')
  const requiredFields = modelFields.filter((f) => f.isRequired).map((f) => f.fieldName)
  const requiredLine =
    requiredFields.length > 0 ? `\n  required: [${quotedList(requiredFields, "'")}] as const,` : ''
  const additionalProps = objectType === 'loose' ? 'true' : 'false'
  return `export const ${modelName}Schema = {\n  type: 'object' as const,\n  properties: {\n${properties}\n  },${requiredLine}\n  additionalProperties: ${additionalProps},\n} as const`
}

export function makeAjvRelations(
  model: { readonly name: string },
  relProps: readonly {
    readonly key: string
    readonly targetModel: string
    readonly isMany: boolean
  }[],
  options?: { readonly includeType?: boolean },
) {
  if (relProps.length === 0) return null
  const base = `    ...${model.name}Schema.properties,`
  const rels = relProps
    .map(
      (r) =>
        `    ${r.key}: ${r.isMany ? `{ type: 'array' as const, items: ${r.targetModel}Schema }` : `${r.targetModel}Schema`},`,
    )
    .join('\n')
  const typeLine =
    options?.includeType === true
      ? `\n\nexport type ${model.name}Relations = FromSchema<typeof ${model.name}RelationsSchema>`
      : ''
  return `export const ${model.name}RelationsSchema = {\n  type: 'object' as const,\n  properties: {\n${base}\n${rels}\n  },\n  additionalProperties: false,\n} as const${typeLine}`
}

export function ajvSchemaCode(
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
    importStatement: type ? `import type { FromSchema } from 'json-schema-to-ts'` : '',
    annotationPrefix: '@j.',
    extractValidation: makeValidationExtractor('@j.'),
    inferType: makeAjvInfer,
    schemas: makeAjvSchemas,
    typeMapping: PRISMA_TO_AJV,
    ...(enums === undefined ? {} : { enums }),
    formatEnum: makeAjvEnumExpression,
    wrapList: makeAjvListExpression,
  })
}
