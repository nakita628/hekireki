import type { DMMF } from '@prisma/generator-helper'
import * as z from 'zod'

import { isAnnotationLine } from '../../../utils/annotation/index.js'
import { indexByName, nonNull } from '../../../utils/list/index.js'
import { erKey, erRelations } from '../../../utils/prisma/er-relation.js'
import { dbNameOf, fieldNamesOf, scalarFieldsOf } from '../../../utils/prisma/model.js'
import { hasNativeType } from '../../../utils/prisma/native-type.js'

const DefaultValue = z
  .union([
    z.string(),
    z.number(),
    z.boolean(),
    z
      .object({
        name: z.string().meta({ description: 'The function name.', example: 'now' }),
        args: z
          .array(z.union([z.string(), z.number()]))
          .readonly()
          .meta({ description: 'The literal arguments.', example: [] }),
      })
      .readonly(),
    z.array(z.union([z.string(), z.number(), z.boolean()])).readonly(),
  ])
  .optional()
  .meta({ description: 'The @default value, a literal or a function call.' })

const NativeType = z
  .tuple([
    z.string().meta({ description: 'The @db.* type name.', example: 'VarChar' }),
    z
      .array(z.string())
      .readonly()
      .meta({ description: 'Its arguments.', example: ['64'] }),
  ])
  .readonly()
  .nullish()
  .meta({ description: 'The @db.* native type name and its arguments.' })

// The part of a DMMF field the renderers read; Prisma's own type is assignable to it.
const Field = z
  .object({
    name: z.string().meta({ description: 'The field name as declared.', example: 'authorId' }),
    dbName: z
      .string()
      .nullish()
      .meta({ description: 'The @map column name, when set.', example: 'author_id' }),
    kind: z
      .enum(['scalar', 'object', 'enum', 'unsupported'])
      .meta({ description: 'What the field holds.', example: 'scalar' }),
    type: z.string().meta({ description: 'The declared type.', example: 'Int' }),
    isList: z.boolean().meta({ description: 'Whether the field is a list.', example: false }),
    isRequired: z.boolean().meta({ description: 'Whether the field is required.', example: true }),
    isId: z.boolean().meta({ description: 'Whether the field is @id.', example: false }),
    isUnique: z.boolean().meta({ description: 'Whether the field is @unique.', example: false }),
    isUpdatedAt: z
      .boolean()
      .optional()
      .meta({ description: 'Whether the field carries @updatedAt.', example: false }),
    documentation: z
      .string()
      .optional()
      .meta({ description: 'The /// comment above the field.', example: 'The author.' }),
    default: DefaultValue,
    nativeType: NativeType,
    relationName: z
      .string()
      .optional()
      .meta({ description: 'The relation this object field belongs to.', example: 'PostToUser' }),
    relationFromFields: z
      .array(z.string())
      .readonly()
      .optional()
      .meta({ description: 'The scalar fields holding the foreign key.', example: ['authorId'] }),
    relationToFields: z
      .array(z.string())
      .readonly()
      .optional()
      .meta({ description: 'The fields they reference.', example: ['id'] }),
    relationOnDelete: z
      .string()
      .optional()
      .meta({ description: 'The @relation(onDelete:) action.', example: 'Cascade' }),
    relationOnUpdate: z
      .string()
      .optional()
      .meta({ description: 'The @relation(onUpdate:) action.', example: 'Cascade' }),
  })
  .readonly()
  .meta({ description: 'A DMMF field as Prisma parsed it' })

// Stays a DMMF model: makeRelations hands it to prisma/relation.ts, which is typed on Prisma's own.
const Model = z.custom<DMMF.Model>().meta({ description: 'A DMMF model as Prisma parsed it' })

// The part of a DMMF index the renderers read.
const Index = z
  .object({
    model: z.string().meta({ description: 'The model it is declared on.', example: 'Post' }),
    type: z
      .enum(['id', 'normal', 'unique', 'fulltext'])
      .meta({ description: 'Which block attribute it came from.', example: 'unique' }),
    isDefinedOnField: z
      .boolean()
      .meta({ description: 'Whether it came from a field attribute.', example: false }),
    name: z
      .string()
      .nullish()
      .meta({ description: 'The `name:` argument, when given.', example: 'byEmail' }),
    dbName: z
      .string()
      .nullish()
      .meta({ description: 'The `map:` constraint name, when given.', example: 'post_slug_key' }),
    fields: z
      .array(
        z
          .object({
            name: z.string().meta({ description: 'The field name.', example: 'email' }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'The fields the index covers, in order.' }),
  })
  .readonly()
  .meta({ description: 'A DMMF index as Prisma parsed it' })

// The part of a DMMF enum the renderers read.
const DatamodelEnum = z
  .object({
    name: z.string().meta({ description: 'The enum name as declared.', example: 'Role' }),
    dbName: z
      .string()
      .nullish()
      .meta({ description: 'The @@map type name, when set.', example: 'role' }),
    documentation: z
      .string()
      .optional()
      .meta({ description: 'The /// comment above the block.', example: 'Who someone is.' }),
    values: z
      .array(
        z
          .object({
            name: z.string().meta({ description: 'The member name.', example: 'ADMIN' }),
            dbName: z
              .string()
              .nullish()
              .meta({ description: 'The @map stored value, when set.', example: 'admin' }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'The members of the enum, in order.' }),
  })
  .readonly()
  .meta({ description: 'A DMMF enum as Prisma parsed it' })

const MakeDefaultTextInput = z
  .object({
    kind: z
      .enum(['scalar', 'object', 'enum', 'unsupported'])
      .meta({ description: 'What the field holds.', example: 'scalar' }),
    default: DefaultValue,
  })
  .readonly()
  .meta({ description: 'The kind and default of a DMMF field' })

const DefaultCall = z
  .object({
    name: z.string().meta({ description: 'The function name.', example: 'now' }),
    args: z
      .array(z.union([z.string(), z.number(), z.boolean()]))
      .meta({ description: 'The literal arguments.', example: [] }),
  })
  .meta({ description: 'A `@default(fn(args))` value as DMMF encodes it' })

const DefaultList = z
  .array(z.union([z.string(), z.number(), z.boolean()]))
  .meta({ description: 'A `@default([...])` list value as DMMF encodes it' })

// A literal as `@default(...)` writes it: an enum member bare, any other string quoted.
function scalarText(item: string | number | boolean, kind: string) {
  if (typeof item !== 'string') return String(item)
  return kind === 'enum' ? item : JSON.stringify(item)
}

// Whether an optional name or text is there and not empty.
function isFilled(text: string | null | undefined): text is string {
  return text !== null && text !== undefined && text !== ''
}

/**
 * Renders a field default the way it is written in a Prisma schema: `now()`, `"anonymous"`, `VIEWER`.
 *
 * @param input.kind - what the field holds; an enum default is a bare member name
 * @param input.default - the `@default` value, a literal or a function call
 * @returns the text inside `@default(...)`, or null when the field has none
 * @example
 * makeDefaultText({ kind: 'scalar', default: { name: 'now', args: [] } })
 * // 'now()'
 */
export function makeDefaultText(input: z.infer<typeof MakeDefaultTextInput>) {
  const value = input.default
  if (value === undefined) return null
  const scalar = (item: string | number | boolean) => scalarText(item, input.kind)
  const result = z.union([DefaultCall, DefaultList]).safeParse(value)
  if (!result.success) return typeof value === 'object' ? JSON.stringify(value) : scalar(value)
  if (Array.isArray(result.data)) return `[${result.data.map(scalar).join(', ')}]`
  const args = result.data.args.map((arg) =>
    typeof arg === 'string' ? JSON.stringify(arg) : String(arg),
  )
  return `${result.data.name}(${args.join(', ')})`
}

const MakeNativeTypeAttributeInput = z
  .object({ nativeType: NativeType })
  .readonly()
  .meta({ description: 'The nativeType tuple of a DMMF field' })

/**
 * Renders `@db.VarChar(64)` from a DMMF native type tuple.
 *
 * @param input.nativeType - the `@db.*` native type name and its arguments
 * @returns the attribute, or null when the field has no native type
 * @example
 * makeNativeTypeAttribute({ nativeType: ['VarChar', ['64']] })
 * // '@db.VarChar(64)'
 */
export function makeNativeTypeAttribute(input: z.infer<typeof MakeNativeTypeAttributeInput>) {
  if (!hasNativeType(input)) return null
  const [name, args] = input.nativeType
  return args.length > 0 ? `@db.${name}(${args.join(', ')})` : `@db.${name}`
}

const MakeRelationNameInput = z
  .object({
    a: z.string().meta({ description: 'One model of the relation.', example: 'User' }),
    b: z.string().meta({ description: 'The other model of the relation.', example: 'Post' }),
  })
  .readonly()
  .meta({ description: 'The two model names of a relation', example: { a: 'User', b: 'Post' } })

/**
 * Prisma's implicit relation name: both model names sorted and joined with `To`.
 *
 * @param input.a - one model of the relation
 * @param input.b - the other model of the relation
 * @returns the relation name Prisma gives it when none is written
 * @example
 * makeRelationName({ a: 'User', b: 'Post' })
 * // 'PostToUser'
 */
export function makeRelationName(input: z.infer<typeof MakeRelationNameInput>) {
  return [input.a, input.b].toSorted().join('To')
}

const MakeRelationAttributeInput = z
  .object({
    field: Field,
    modelName: z.string().meta({ description: 'The model the field belongs to.', example: 'Post' }),
  })
  .readonly()
  .meta({ description: 'A DMMF field and the model it belongs to' })

/**
 * Renders `@relation(...)` for an object field, or null when the field carries no relation attribute.
 *
 * @param input.field - the DMMF field, with its relation name, `fields`, `references` and actions
 * @param input.modelName - the model the field belongs to, to tell a written name from the implicit one
 * @returns the attribute, or null
 * @example
 * makeRelationAttribute({
 *   modelName: 'Post',
 *   field: {
 *     name: 'author', kind: 'object', type: 'User', isList: false, isRequired: true, isId: false, isUnique: false,
 *     relationName: 'PostToUser', relationFromFields: ['authorId'], relationToFields: ['id'], relationOnDelete: 'Cascade',
 *   },
 * })
 * // '@relation(fields: [authorId], references: [id], onDelete: Cascade)'
 */
export function makeRelationAttribute(input: z.infer<typeof MakeRelationAttributeInput>) {
  const { field, modelName } = input
  if (field.kind !== 'object') return null
  const customName =
    isFilled(field.relationName) &&
    field.relationName !== makeRelationName({ a: modelName, b: field.type })
      ? [JSON.stringify(field.relationName)]
      : []
  const fromFields = field.relationFromFields ?? []
  const toFields = field.relationToFields ?? []
  const fk =
    fromFields.length > 0
      ? [`fields: [${fromFields.join(', ')}]`, `references: [${toFields.join(', ')}]`]
      : []
  const actions = [
    ...(isFilled(field.relationOnDelete) ? [`onDelete: ${field.relationOnDelete}`] : []),
    ...(isFilled(field.relationOnUpdate) ? [`onUpdate: ${field.relationOnUpdate}`] : []),
  ]
  const parts = [...customName, ...fk, ...actions]
  return parts.length > 0 ? `@relation(${parts.join(', ')})` : null
}

const MakeDocumentationInput = z
  .object({
    documentation: z.string().optional().meta({
      description: 'The /// comment above a field or block.',
      example: 'Primary key\n@z.uuid()',
    }),
  })
  .readonly()
  .meta({ description: 'A DMMF doc comment', example: { documentation: 'Primary key\n@z.uuid()' } })

/**
 * Separates hekireki annotations (`@z.uuid()`, `@relation ...`) from the prose of a doc comment.
 *
 * @param input.documentation - the `///` comment above a field or block
 * @returns the prose (null when there is none) and the annotation lines
 * @example
 * makeDocumentation({ documentation: 'Primary key\n@z.uuid()' })
 * // { documentation: 'Primary key', annotations: ['@z.uuid()'] }
 */
export function makeDocumentation(input: z.infer<typeof MakeDocumentationInput>) {
  const lines = input.documentation?.split('\n') ?? []
  const annotations = lines.map((l) => l.trim()).filter((l) => isAnnotationLine(l))
  const prose = lines
    .filter((l) => !isAnnotationLine(l))
    .join('\n')
    .trim()
  return { documentation: prose === '' ? null : prose, annotations }
}

const MakeIndexAttributeInput = z
  .object({ index: Index })
  .readonly()
  .meta({ description: 'A DMMF index' })

/**
 * Renders `@@unique([a, b], name: "x", map: "y")` and friends.
 *
 * @param input.index - the DMMF index: its kind, the fields it covers, and its `name:` and `map:`
 * @returns the block attribute
 * @example
 * makeIndexAttribute({
 *   index: { model: 'User', type: 'unique', isDefinedOnField: false, name: null, dbName: 'user_email_key', fields: [{ name: 'email' }, { name: 'role' }] },
 * })
 * // '@@unique([email, role], map: "user_email_key")'
 */
export function makeIndexAttribute(input: z.infer<typeof MakeIndexAttributeInput>) {
  const { index } = input
  const keyword = { id: '@@id', unique: '@@unique', normal: '@@index', fulltext: '@@fulltext' }[
    index.type
  ]
  const parts = [
    `[${fieldNamesOf(index).join(', ')}]`,
    ...(isFilled(index.name) ? [`name: ${JSON.stringify(index.name)}`] : []),
    ...(isFilled(index.dbName) ? [`map: ${JSON.stringify(index.dbName)}`] : []),
  ]
  return `${keyword}(${parts.join(', ')})`
}

const MakeIndexInput = z.object({ index: Index }).readonly().meta({ description: 'A DMMF index' })

/** Maps a DMMF index to the studio contract. */
function makeIndex(input: z.infer<typeof MakeIndexInput>) {
  const { index } = input
  return {
    type: index.type,
    name: index.name ?? null,
    dbName: index.dbName ?? null,
    fields: fieldNamesOf(index),
    attribute: makeIndexAttribute(input),
  }
}

const MakeForeignKeyFieldsInput = z
  .object({ model: Model })
  .readonly()
  .meta({ description: 'A DMMF model' })

/** Names of the scalar fields that back a relation (`@relation(fields: [...])`) on the model. */
function makeForeignKeyFields(input: z.infer<typeof MakeForeignKeyFieldsInput>) {
  return new Set(
    input.model.fields.flatMap((f) => (f.kind === 'object' ? (f.relationFromFields ?? []) : [])),
  )
}

const MakeFieldInput = z
  .object({
    field: Field,
    modelName: z.string().meta({ description: 'The model the field belongs to.', example: 'Post' }),
    foreignKeys: z
      .set(z.string())
      .meta({ description: 'The names of the fields that hold a foreign key.' }),
  })
  .readonly()
  .meta({ description: 'A DMMF field with its model name and the model foreign-key field names' })

// The relation a relation field takes part in, or null for any other field.
function relationOf(field: z.infer<typeof MakeFieldInput>['field']) {
  if (field.kind !== 'object' || !isFilled(field.relationName)) return null
  return {
    name: field.relationName,
    fromFields: [...(field.relationFromFields ?? [])],
    toFields: [...(field.relationToFields ?? [])],
    onDelete: field.relationOnDelete ?? null,
    onUpdate: field.relationOnUpdate ?? null,
  }
}

/** Maps a DMMF field to the studio contract, rendering its attributes as Prisma writes them. */
function makeField(input: z.infer<typeof MakeFieldInput>) {
  const { field, modelName, foreignKeys } = input
  const defaultValue = makeDefaultText({ kind: field.kind, default: field.default })
  const nativeType = makeNativeTypeAttribute({ nativeType: field.nativeType })
  const relationAttribute = makeRelationAttribute({ field, modelName })
  const docs = makeDocumentation({ documentation: field.documentation })
  const attributes = [
    ...(field.isId ? ['@id'] : []),
    ...(field.isUnique ? ['@unique'] : []),
    ...(defaultValue === null ? [] : [`@default(${defaultValue})`]),
    ...(field.isUpdatedAt === true ? ['@updatedAt'] : []),
    ...(isFilled(field.dbName) ? [`@map(${JSON.stringify(field.dbName)})`] : []),
    ...nonNull(nativeType),
    ...nonNull(relationAttribute),
  ]
  const relation = relationOf(field)
  return {
    name: field.name,
    dbName: field.dbName ?? null,
    kind: field.kind,
    type: field.type,
    isList: field.isList,
    isRequired: field.isRequired,
    isId: field.isId,
    isUnique: field.isUnique,
    isUpdatedAt: field.isUpdatedAt ?? false,
    isForeignKey: foreignKeys.has(field.name),
    default: defaultValue,
    nativeType,
    documentation: docs.documentation,
    annotations: docs.annotations,
    relation,
    attributes,
  }
}

const MakeLocationInput = z
  .object({
    blocks: z
      .array(
        z
          .object({
            type: z
              .enum(['model', 'view', 'type', 'enum', 'datasource', 'generator'])
              .meta({ description: 'The block keyword.', example: 'model' }),
            name: z.string().meta({ description: 'The declared name.', example: 'User' }),
            file: z.string().meta({
              description: 'The file as Studio loaded it.',
              example: 'prisma/schema.prisma',
            }),
            line: z
              .number()
              .int()
              .min(1)
              .meta({ description: 'The 1-based line of the block header.', example: 7 }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'Every block of the loaded files, as the language server lists them.' }),
    types: z
      .array(z.enum(['model', 'view', 'type', 'enum', 'datasource', 'generator']))
      .readonly()
      .meta({ description: 'The block kinds that count.', example: ['model', 'view'] }),
    name: z.string().meta({ description: 'The block name.', example: 'User' }),
  })
  .readonly()
  .meta({
    description: 'The outlined blocks and the one to locate',
    example: { blocks: [], types: ['model', 'view'], name: 'User' },
  })

/**
 * The file and 1-based line of the first block of one of the kinds with the name, or null.
 *
 * @param input.blocks - every block of the loaded files, as the language server lists them
 * @param input.types - the block kinds that count
 * @param input.name - the block name
 * @returns where the block is declared, or null when no block matches
 * @example
 * makeLocation({
 *   blocks: [{ type: 'model', name: 'User', file: 'schema.prisma', line: 7 }],
 *   types: ['model', 'view'],
 *   name: 'User',
 * })
 * // { file: 'schema.prisma', line: 7 }
 */
export function makeLocation(input: z.infer<typeof MakeLocationInput>) {
  const types = new Set(input.types)
  const block = input.blocks.find((b) => types.has(b.type) && b.name === input.name)
  return block === undefined ? null : { file: block.file, line: block.line }
}

const MakeModelInput = z
  .object({
    model: Model,
    indexes: z.array(Index).readonly().meta({ description: 'Every index of the datamodel.' }),
    blocks: z
      .array(
        z
          .object({
            type: z
              .enum(['model', 'view', 'type', 'enum', 'datasource', 'generator'])
              .meta({ description: 'The block keyword.', example: 'model' }),
            name: z.string().meta({ description: 'The declared name.', example: 'User' }),
            file: z.string().meta({
              description: 'The file as Studio loaded it.',
              example: 'prisma/schema.prisma',
            }),
            line: z
              .number()
              .int()
              .min(1)
              .meta({ description: 'The 1-based line of the block header.', example: 7 }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'Every block of the loaded files, as the language server lists them.' }),
  })
  .readonly()
  .meta({ description: 'A DMMF model, the datamodel indexes and the outlined blocks' })

/** Maps a DMMF model to the studio contract, with block-level indexes and `@@` attributes rendered. */
function makeModel(input: z.infer<typeof MakeModelInput>) {
  const { model, indexes, blocks } = input
  const blockIndexes = indexes
    .filter((i) => i.model === model.name && !i.isDefinedOnField)
    .map((index) => makeIndex({ index }))
  const docs = makeDocumentation({ documentation: model.documentation })
  const foreignKeys = makeForeignKeyFields({ model })
  return {
    name: model.name,
    dbName: model.dbName ?? null,
    documentation: docs.documentation,
    annotations: docs.annotations,
    fields: model.fields.map((field) => makeField({ field, modelName: model.name, foreignKeys })),
    primaryKey: model.primaryKey === null ? null : [...model.primaryKey.fields],
    indexes: blockIndexes,
    attributes: [
      ...blockIndexes.map((i) => i.attribute),
      ...(isFilled(model.dbName) ? [`@@map(${JSON.stringify(model.dbName)})`] : []),
      ...(isFilled(model.schema) ? [`@@schema(${JSON.stringify(model.schema)})`] : []),
    ],
    location: makeLocation({ blocks, types: ['model', 'view'], name: model.name }),
  }
}

const MakeEnumInput = z
  .object({
    value: DatamodelEnum,
    blocks: z
      .array(
        z
          .object({
            type: z
              .enum(['model', 'view', 'type', 'enum', 'datasource', 'generator'])
              .meta({ description: 'The block keyword.', example: 'model' }),
            name: z.string().meta({ description: 'The declared name.', example: 'User' }),
            file: z.string().meta({
              description: 'The file as Studio loaded it.',
              example: 'prisma/schema.prisma',
            }),
            line: z
              .number()
              .int()
              .min(1)
              .meta({ description: 'The 1-based line of the block header.', example: 7 }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'Every block of the loaded files, as the language server lists them.' }),
  })
  .readonly()
  .meta({ description: 'A DMMF enum and the outlined blocks' })

/** Maps a DMMF enum to the studio contract. */
function makeEnum(input: z.infer<typeof MakeEnumInput>) {
  const { value, blocks } = input
  return {
    name: value.name,
    dbName: value.dbName ?? null,
    documentation: makeDocumentation({ documentation: value.documentation }).documentation,
    values: value.values.map((v) => ({ name: v.name, dbName: v.dbName ?? null })),
    location: makeLocation({ blocks, types: ['enum'], name: value.name }),
  }
}

const MakeRelationsInput = z
  .object({
    models: z.array(Model).readonly().meta({ description: 'Every model of the datamodel.' }),
  })
  .readonly()
  .meta({ description: 'The DMMF models of a datamodel' })

/**
 * Foreign-key, `/// @relation` and implicit many-to-many relations in the studio contract.
 *
 * @param input.models - every model of the datamodel
 * @returns each relation with its id, name, origin, both ends and its referential actions
 * @example
 * // dmmf parsed from `model User { id Int @id  posts Post[] }` and
 * // `model Post { id Int @id  authorId Int  author User @relation(fields: [authorId], references: [id], onDelete: Cascade) }`
 * makeRelations({ models: dmmf.datamodel.models }).map((relation) => [relation.id, relation.name, relation.onDelete])
 * // [['User.id->Post.authorId', 'PostToUser', 'Cascade']]
 */
export function makeRelations(input: z.infer<typeof MakeRelationsInput>) {
  const { models } = input
  const byName = indexByName(models)
  return erRelations(models).map((relation) => {
    const child = byName.get(relation.to.model)
    const fkField = child?.fields.find(
      (f) =>
        f.kind === 'object' &&
        f.type === relation.from.model &&
        (f.relationFromFields ?? []).includes(relation.to.field),
    )
    return {
      id: erKey(relation),
      name: relation.name ?? fkField?.relationName ?? null,
      origin: relation.origin,
      from: relation.from,
      to: relation.to,
      onDelete: fkField?.relationOnDelete ?? null,
      onUpdate: fkField?.relationOnUpdate ?? null,
    }
  })
}

const MakeSchemaInput = z
  .object({
    dmmf: z
      .object({
        datamodel: z
          .object({
            models: z.array(Model).readonly().meta({ description: 'Every model block.' }),
            enums: z.array(DatamodelEnum).readonly().meta({ description: 'Every enum block.' }),
            indexes: z.array(Index).readonly().meta({ description: 'Every index of every model.' }),
          })
          .readonly()
          .meta({ description: 'The blocks Prisma parsed from the files.' }),
      })
      .readonly()
      .meta({ description: 'The document Prisma parsed from the files.' }),
    files: z
      .array(
        z
          .object({
            path: z.string().meta({
              description: 'The file path as Studio loaded it.',
              example: 'prisma/schema.prisma',
            }),
            content: z.string().meta({
              description: 'The whole file content.',
              example: 'model User {\n  id Int @id\n}\n',
            }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'The loaded schema files.' }),
    provider: z.string().nullable().meta({
      description: 'The provider of the first datasource, as Prisma read it.',
      example: 'postgresql',
    }),
    blocks: z
      .array(
        z
          .object({
            type: z
              .enum(['model', 'view', 'type', 'enum', 'datasource', 'generator'])
              .meta({ description: 'The block keyword.', example: 'model' }),
            name: z.string().meta({ description: 'The declared name.', example: 'User' }),
            file: z.string().meta({
              description: 'The file as Studio loaded it.',
              example: 'prisma/schema.prisma',
            }),
            line: z
              .number()
              .int()
              .min(1)
              .meta({ description: 'The 1-based line of the block header.', example: 7 }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'Every block of the loaded files, as the language server lists them.' }),
  })
  .readonly()
  .meta({
    description:
      'A parsed DMMF document, the files it came from, the datasource provider and the outlined blocks',
  })

/**
 * The whole studio schema contract from a DMMF document.
 *
 * @param input.dmmf - the document Prisma parsed from the files: its models, enums and indexes
 * @param input.files - the loaded schema files
 * @param input.provider - the provider of the first datasource, as Prisma read it
 * @param input.blocks - every block of the loaded files, as the language server lists them
 * @returns the files, the provider, the models and enums with their attributes rendered, and the relations
 * @example
 * // dmmf parsed from `model User { id Int @id  posts Post[] }` and
 * // `model Post { id Int @id  authorId Int  author User @relation(fields: [authorId], references: [id], onDelete: Cascade) }`
 * makeSchema({ dmmf, files, provider: 'sqlite', blocks: [] }).models[1].fields[2].attributes
 * // ['@relation(fields: [authorId], references: [id], onDelete: Cascade)']
 */
export function makeSchema(input: z.infer<typeof MakeSchemaInput>) {
  const { dmmf, files, provider, blocks } = input
  const { models, enums, indexes } = dmmf.datamodel
  return {
    files: files.map((f) => ({ path: f.path, content: f.content })),
    provider,
    models: models.map((model) => makeModel({ model, indexes, blocks })),
    enums: enums.map((value) => makeEnum({ value, blocks })),
    relations: makeRelations({ models }),
  }
}

const AnalysisDialect = z
  .enum(['postgresql', 'mysql', 'sqlite'])
  .meta({ description: 'The SQL dialect the analysis reads types for', example: 'postgresql' })

const MakeAnalysisSchemaInput = z
  .object({
    dialect: AnalysisDialect.nullable().meta({
      description: 'The dialect of the connected database, or null while none is connected.',
      example: 'sqlite',
    }),
    provider: z.string().nullable().meta({
      description: 'The datasource provider of the schema, the fallback for the dialect.',
      example: 'postgresql',
    }),
    models: z
      .array(
        z
          .object({
            name: z.string().meta({ description: 'The model name as declared.', example: 'User' }),
            dbName: z
              .string()
              .nullable()
              .meta({ description: 'The @@map table name, when set.', example: 'users' }),
            fields: z
              .array(
                z
                  .object({
                    name: z
                      .string()
                      .meta({ description: 'The Prisma field name.', example: 'createdAt' }),
                    dbName: z.string().nullable().meta({
                      description: 'The @map column name, when set.',
                      example: 'created_at',
                    }),
                    kind: z.string().meta({
                      description: 'scalar, object, enum or unsupported.',
                      example: 'scalar',
                    }),
                    type: z
                      .string()
                      .meta({ description: 'The declared type.', example: 'DateTime' }),
                    isList: z
                      .boolean()
                      .meta({ description: 'Whether the field is a list.', example: false }),
                    isRequired: z
                      .boolean()
                      .meta({ description: 'Whether the field is required.', example: true }),
                    nativeType: z.string().nullable().meta({
                      description: 'The `@db.*` attribute as written, when declared.',
                      example: '@db.VarChar(255)',
                    }),
                  })
                  .readonly(),
              )
              .readonly()
              .meta({ description: 'The fields of the model, relations included.' }),
          })
          .readonly(),
      )
      .readonly()
      .meta({ description: 'The models of the schema.' }),
  })
  .readonly()
  .meta({
    description: 'The Prisma models the SQL analysis reads its tables from',
    example: { dialect: 'sqlite', provider: 'sqlite', models: [] },
  })

/** The column type Prisma migrates a scalar to when no `@db.*` attribute says otherwise. */
const PRISMA_COLUMN_TYPES: Readonly<
  Record<z.infer<typeof AnalysisDialect>, Readonly<Record<string, string>>>
> = {
  postgresql: {
    Int: 'int4',
    BigInt: 'int8',
    Float: 'float8',
    Decimal: 'numeric',
    String: 'text',
    Boolean: 'bool',
    DateTime: 'timestamp',
    Json: 'jsonb',
    Bytes: 'bytea',
  },
  mysql: {
    Int: 'int',
    BigInt: 'bigint',
    Float: 'double',
    Decimal: 'decimal',
    String: 'varchar',
    Boolean: 'tinyint',
    DateTime: 'datetime',
    Json: 'json',
    Bytes: 'longblob',
  },
  sqlite: {
    Int: 'INTEGER',
    BigInt: 'BIGINT',
    Float: 'REAL',
    Decimal: 'DECIMAL',
    String: 'TEXT',
    Boolean: 'BOOLEAN',
    DateTime: 'DATETIME',
    Json: 'JSONB',
    Bytes: 'BLOB',
  },
}

/** An enum column is stored as text everywhere; MySQL has its own `enum` type for it. */
const ENUM_COLUMN_TYPES = {
  postgresql: 'text',
  mysql: 'enum',
  sqlite: 'TEXT',
} as const satisfies Readonly<Record<z.infer<typeof AnalysisDialect>, string>>

function analysisDialect(input: z.infer<typeof MakeAnalysisSchemaInput>) {
  if (input.dialect !== null) return input.dialect
  const result = AnalysisDialect.safeParse(input.provider)
  return result.success ? result.data : 'sqlite'
}

function columnDataType(
  dialect: z.infer<typeof AnalysisDialect>,
  field: z.infer<typeof MakeAnalysisSchemaInput>['models'][number]['fields'][number],
) {
  // `@db.VarChar(255)` is the type as PostgreSQL / MySQL spell it, minus the attribute prefix.
  const native = field.nativeType === null ? null : field.nativeType.replace(/^@db\./u, '')
  const base =
    native ??
    (field.kind === 'enum'
      ? ENUM_COLUMN_TYPES[dialect]
      : (PRISMA_COLUMN_TYPES[dialect][field.type] ?? 'unknown'))
  return field.isList && dialect === 'postgresql' ? `${base}[]` : base
}

/**
 * The tables the SQL analysis runs against, read off the Prisma models: `@@map` / `@map` give
 * the names the database knows, relation fields are left out (they are not columns), and a
 * scalar's column type is its `@db.*` attribute or the type Prisma migrates it to.
 *
 * @param input.dialect - the dialect of the connected database, or null while none is connected
 * @param input.provider - the datasource provider of the schema, the fallback for the dialect
 * @param input.models - the models of the schema, relations included
 * @returns the dialect the analysis reads types for, and the tables with their columns
 * @example
 * makeAnalysisSchema({
 *   dialect: null,
 *   provider: 'postgresql',
 *   models: [{ name: 'User', dbName: 'users', fields: [
 *     { name: 'tags', dbName: null, kind: 'scalar', type: 'String', isList: true, isRequired: true, nativeType: null },
 *     { name: 'posts', dbName: null, kind: 'object', type: 'Post', isList: true, isRequired: true, nativeType: null },
 *   ] }],
 * })
 * // { dialect: 'postgresql', tables: [{ name: 'users', columns: [{ name: 'tags', dataType: 'text[]', nullable: false }] }] }
 */
export function makeAnalysisSchema(input: z.infer<typeof MakeAnalysisSchemaInput>) {
  const dialect = analysisDialect(input)
  return {
    dialect,
    tables: input.models.map((model) => ({
      name: dbNameOf(model),
      columns: scalarFieldsOf(model).map((field) => ({
        name: dbNameOf(field),
        dataType: columnDataType(dialect, field),
        nullable: !field.isRequired,
      })),
    })),
  }
}
