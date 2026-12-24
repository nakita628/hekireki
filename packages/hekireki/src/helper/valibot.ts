import { makeValidationExtractor } from '../utils/annotation/index.js'
import { quotedList } from '../utils/literal/quoted.js'
import {
  makePropertiesGenerator,
  schemaFromFields,
  validationSchemas,
} from './validation-schema.js'

export function makeValibotInfer(modelName: string) {
  return `export type ${modelName} = v.InferOutput<typeof ${modelName}Schema>`
}

const VALIBOT_OBJECT_WRAPPER = { strict: 'strictObject', loose: 'looseObject' } as const

export function makeValibotSchema(
  modelName: string,
  fields: string,
  objectType?: 'strict' | 'loose',
) {
  const wrapper = objectType === undefined ? 'object' : VALIBOT_OBJECT_WRAPPER[objectType]
  return `export const ${modelName}Schema = v.${wrapper}({\n${fields}\n})`
}

export function makeValibotEnumExpression(values: readonly string[]) {
  return `picklist([${quotedList(values, "'")}])`
}

function makeValibotListExpression(element: string) {
  return `array(v.${element})`
}

export const PRISMA_TO_VALIBOT: { [k: string]: string } = {
  String: 'string()',
  Int: 'number()',
  Float: 'number()',
  Boolean: 'boolean()',
  DateTime: 'date()',
  BigInt: 'bigint()',
  Decimal: 'number()',
  Json: 'unknown()',
  Bytes: 'any()',
}

export function makeValibotSchemas(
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
  return schemaFromFields(
    modelFields,
    makeValibotSchema,
    makePropertiesGenerator('v', (expr, isRequired) =>
      isRequired ? expr : `v.exactOptional(${expr})`,
    ),
    objectType,
  )
}

export function makeValibotRelations(
  model: { readonly name: string },
  relProps: readonly {
    readonly key: string
    readonly targetModel: string
    readonly isMany: boolean
  }[],
  options?: { readonly includeType?: boolean },
) {
  if (relProps.length === 0) return null
  const base = `  ...${model.name}Schema.entries,`
  const rels = relProps
    .map(
      (r) =>
        `  ${r.key}: ${r.isMany ? `v.array(${r.targetModel}Schema)` : `${r.targetModel}Schema`},`,
    )
    .join('\n')
  const typeLine =
    options?.includeType === true
      ? `\n\nexport type ${model.name}Relations = v.InferOutput<typeof ${model.name}RelationsSchema>`
      : ''
  return `export const ${model.name}RelationsSchema = v.object({\n${base}\n${rels}\n})${typeLine}`
}

export function valibotSchemaCode(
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
    importStatement: `import * as v from 'valibot'`,
    annotationPrefix: '@v.',
    extractValidation: makeValidationExtractor('@v.'),
    inferType: makeValibotInfer,
    schemas: makeValibotSchemas,
    typeMapping: PRISMA_TO_VALIBOT,
    ...(enums === undefined ? {} : { enums }),
    formatEnum: makeValibotEnumExpression,
    wrapList: makeValibotListExpression,
  })
}
