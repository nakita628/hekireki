import type { DMMF } from '@prisma/generator-helper'

import { makeValidationExtractor, stripAnnotations } from '../utils/annotation/index.js'
import { nonNull } from '../utils/list/index.js'
import { PYTHON_KEYWORDS, pythonDocstringLines } from '../utils/literal/python.js'
import { makePascalCase } from '../utils/naming/case.js'

const PRISMA_TO_PYDANTIC: { [k: string]: string } = {
  String: 'str',
  Int: 'int',
  BigInt: 'int',
  Float: 'float',
  Decimal: 'Decimal',
  Boolean: 'bool',
  DateTime: 'datetime',
  Json: 'JsonValue',
  Bytes: 'bytes',
}

export function pydanticFieldName(name: string) {
  return PYTHON_KEYWORDS.has(name) ? `${name}_` : name
}

// Names an `@p.` annotation (or the built-in type mapping) may reference,
// grouped by the module that exports them; imports are derived by
// word-boundary matching over the field type expressions.
const PYDANTIC_NAMES = [
  'AnyUrl',
  'AwareDatetime',
  'Base64Bytes',
  'Base64Str',
  'ByteSize',
  'EmailStr',
  'Field',
  'FutureDate',
  'FutureDatetime',
  'HttpUrl',
  'IPvAnyAddress',
  'Json',
  'JsonValue',
  'NaiveDatetime',
  'NegativeFloat',
  'NegativeInt',
  'NonNegativeFloat',
  'NonNegativeInt',
  'NonPositiveFloat',
  'NonPositiveInt',
  'PastDate',
  'PastDatetime',
  'PositiveFloat',
  'PositiveInt',
  'SecretBytes',
  'SecretStr',
  'StrictBool',
  'StrictBytes',
  'StrictFloat',
  'StrictInt',
  'StrictStr',
  'StringConstraints',
  'UUID1',
  'UUID3',
  'UUID4',
  'UUID5',
  'UUID6',
  'UUID7',
  'UUID8',
]

const TYPING_NAMES = ['Annotated', 'Any', 'Literal', 'Optional', 'Union']

const DATETIME_NAMES = ['date', 'datetime', 'time', 'timedelta']

const extractPydanticAnnotation = makeValidationExtractor('@p.')

function pythonBaseType(field: DMMF.Field, enums: readonly DMMF.DatamodelEnum[] | undefined) {
  if (field.kind === 'enum') {
    const enumDef = enums?.find((e) => e.name === field.type)
    return enumDef === undefined
      ? 'str'
      : `Literal[${enumDef.values.map((v) => `"${v.name}"`).join(', ')}]`
  }
  const nativeName = field.nativeType?.[0]
  if (nativeName === 'Uuid') return 'UUID'
  if (nativeName === 'Date') return 'date'
  if (nativeName === 'Time' || nativeName === 'Timetz') return 'time'
  return PRISMA_TO_PYDANTIC[field.type] ?? 'str'
}

/** What follows the annotation: the alias when the attribute is renamed, and `None` when optional. */
function pydanticFieldDefault(fieldName: string, attrName: string, optional: boolean) {
  if (attrName === fieldName) return optional ? ' = None' : ''
  return optional
    ? ` = Field(default=None, alias="${fieldName}")`
    : ` = Field(alias="${fieldName}")`
}

export function makePydanticField(
  field: DMMF.Field,
  enums: readonly DMMF.DatamodelEnum[] | undefined,
) {
  if (field.kind === 'object') return null
  const annotation = extractPydanticAnnotation(field.documentation)
  const base = annotation ?? pythonBaseType(field, enums)
  const withList = field.isList ? `list[${base}]` : base
  const optional = !(field.isRequired || field.isList)
  const typeExpr = optional ? `${withList} | None` : withList
  const attrName = pydanticFieldName(field.name)
  const rhs = pydanticFieldDefault(field.name, attrName, optional)
  return {
    line: `    ${attrName}: ${typeExpr}${rhs}`,
    expression: `${typeExpr}${rhs}`,
  }
}

// Pydantic's own idiom instead of zod-style strictObject/looseObject:
// `/// @p.ConfigDict(extra='forbid')` on the model passes the expression
// through verbatim as `model_config`. Any ConfigDict arguments work; no
// annotation leaves pydantic's default (extra="ignore").
function extractConfigDict(documentation: string | undefined) {
  const annotation = extractPydanticAnnotation(documentation)
  return annotation?.startsWith('ConfigDict(') === true ? annotation : null
}

function makeConfigLine(model: DMMF.Model) {
  const config = extractConfigDict(model.documentation)
  return config === null ? null : `    model_config = ${config}`
}

export function makePydanticModel(
  model: DMMF.Model,
  enums: readonly DMMF.DatamodelEnum[] | undefined,
) {
  const built = model.fields.flatMap((field) => {
    const result = makePydanticField(field, enums)
    return result === null ? [] : [{ field, result }]
  })
  if (built.length === 0) return null

  const configLine = makeConfigLine(model)
  const fieldLines = built.flatMap(({ field, result }) => {
    const lines = pythonDocstringLines(stripAnnotations(field.documentation), '    ')
    lines.unshift(result.line)
    return lines
  })
  const docstring = pythonDocstringLines(stripAnnotations(model.documentation), '    ')

  const sections = [docstring, nonNull(configLine), fieldLines].filter(
    (section) => section.length > 0,
  )
  return [
    `class ${makePascalCase(model.name)}(BaseModel):`,
    sections.map((section) => section.join('\n')).join('\n\n'),
  ].join('\n')
}

function hasGeneratedFields(model: DMMF.Model, enums: readonly DMMF.DatamodelEnum[] | undefined) {
  return model.fields.some((field) => makePydanticField(field, enums) !== null)
}

// zod's `relation = true` equivalent: a `<Model>Relations` subclass of the
// base model whose relation fields reference the base classes (`Post`, not
// `PostRelations`). Emitted after every base class, so no forward references
// are needed. Targets that generate no class (all-relation models) are
// skipped, matching what actually exists in the file.
export function makePydanticRelations(
  model: DMMF.Model,
  models: readonly DMMF.Model[],
  enums: readonly DMMF.DatamodelEnum[] | undefined,
) {
  if (!hasGeneratedFields(model, enums)) return null
  const generatedClasses = new Set(
    models.filter((m) => hasGeneratedFields(m, enums)).map((m) => m.name),
  )
  const relFields = model.fields.filter(
    (field) => field.kind === 'object' && generatedClasses.has(field.type),
  )
  if (relFields.length === 0) return null
  const lines = relFields.map((field) => {
    const target = makePascalCase(field.type)
    const typeExpr = field.isList ? `list[${target}]` : target
    const attrName = pydanticFieldName(field.name)
    const rhs = attrName !== field.name ? ` = Field(alias="${field.name}")` : ''
    return `    ${attrName}: ${typeExpr}${rhs}`
  })
  const className = makePascalCase(model.name)
  return [`class ${className}Relations(${className}):`, ...lines].join('\n')
}

export function collectPydanticImports(
  models: readonly DMMF.Model[],
  enums: readonly DMMF.DatamodelEnum[] | undefined,
  relation = false,
) {
  const included = models.filter((model) => hasGeneratedFields(model, enums))
  const fieldText = included
    .flatMap((model) =>
      model.fields.flatMap((field) => {
        const result = makePydanticField(field, enums)
        return result === null ? [] : [result.expression]
      }),
    )
    .join('\n')
  const relationText = relation
    ? models
        .flatMap((model) => {
          const code = makePydanticRelations(model, models, enums)
          return nonNull(code)
        })
        .join('\n')
    : ''
  const text = [fieldText, relationText].join('\n')
  const used = (names: readonly string[]) =>
    names.filter((name) => new RegExp(`\\b${name}\\b`, 'u').test(text))

  const hasConfig = included.some((model) => extractConfigDict(model.documentation) !== null)
  const pydanticNames = [
    'BaseModel',
    ...(hasConfig ? ['ConfigDict'] : []),
    ...used(PYDANTIC_NAMES),
  ].toSorted()

  const lines = [`from pydantic import ${pydanticNames.join(', ')}`]
  const typingNames = used(TYPING_NAMES)
  if (typingNames.length > 0) {
    lines.push(`from typing import ${typingNames.join(', ')}`)
  }
  if (/\bDecimal\b/u.test(text)) lines.push('from decimal import Decimal')
  const datetimeNames = used(DATETIME_NAMES)
  if (datetimeNames.length > 0) {
    lines.push(`from datetime import ${datetimeNames.join(', ')}`)
  }
  if (/\bUUID\b/u.test(text)) lines.push('from uuid import UUID')
  return lines
}
