import type { DMMF } from '@prisma/generator-helper'

import { indexByName } from '../utils/index.js'

// The relations of a schema: which end holds the foreign key, how the two ends pair up, and the join
// table Prisma keeps an implicit many-to-many relation in.

/**
 * The referential actions a relation field's foreign key gets: the ones `@relation` names, else
 * what Prisma Migrate writes when it names none — `Restrict` on delete for a required relation
 * (`NoAction` on SQL Server, which has no RESTRICT), `SetNull` for an optional one, and `Cascade` on
 * update.
 */
export function referentialActions(field: DMMF.Field, provider?: string) {
  const required = provider === 'sqlserver' ? 'NoAction' : 'Restrict'
  return {
    onDelete: field.relationOnDelete ?? (field.isRequired ? required : 'SetNull'),
    onUpdate: field.relationOnUpdate ?? 'Cascade',
  }
}

/** A relation field that holds the foreign key, in the fields it names. */
type ForeignKeyField = DMMF.Field & { readonly relationFromFields: readonly string[] }

/** Whether a relation field holds the foreign key: the end `@relation(fields: [...])` is on. */
export function isForeignKeyField(field: DMMF.Field): field is ForeignKeyField {
  return field.kind === 'object' && (field.relationFromFields ?? []).length > 0
}

/**
 * The other end of a relation field: the same relation, on the related model, and, which is what
 * tells the two ends of a self-relation apart, not the field itself.
 */
export function backRelation(field: DMMF.Field, owner: DMMF.Model, models: readonly DMMF.Model[]) {
  const related = models.find((m) => m.name === field.type)
  return related?.fields.find(
    (f) =>
      f.kind === 'object' &&
      f.relationName === field.relationName &&
      f.type === owner.name &&
      !(related.name === owner.name && f.name === field.name),
  )
}

/**
 * Whether a list relation field is kept in an implicit join table: it has no `@relation(fields:)`,
 * and its other end is a list too. In a self-relation the other end is another field, never the
 * field itself.
 */
export function isImplicitManyToMany(
  field: DMMF.Field,
  owner: DMMF.Model,
  models: readonly DMMF.Model[],
) {
  return (
    field.kind === 'object' &&
    field.isList &&
    !isForeignKeyField(field) &&
    backRelation(field, owner, models)?.isList === true
  )
}

/**
 * Whether a field of an implicit many-to-many relation is on the side of column `A`: its model's
 * name sorts first, or, in a self-relation, its own name sorts before its other end's.
 */
export function isJoinSideA(field: DMMF.Field, owner: DMMF.Model, inverse: DMMF.Field) {
  return owner.name === field.type ? field.name < inverse.name : owner.name < field.type
}

// The two models an implicit many-to-many joins, the one whose name sorts first (column `A`) before
// the other.
function joinedModels(field: DMMF.Field, owner: DMMF.Model) {
  return owner.name < field.type
    ? { left: owner.name, right: field.type }
    : { left: field.type, right: owner.name }
}

/**
 * The name of an implicit many-to-many relation, which its join table `_<relation>` is called by:
 * the one `@relation` gives, or else the two models' names, the one that sorts first before the
 * other.
 *
 * @example
 * implicitRelationName(tags, post) // 'PostToTag', from either end
 */
export function implicitRelationName(field: DMMF.Field, owner: DMMF.Model) {
  const { left, right } = joinedModels(field, owner)
  return field.relationName ?? `${left}To${right}`
}

/**
 * A relation field as an ORM declares it: the end that holds the foreign key (`belongsTo`), an end of
 * an implicit many-to-many, or the end a foreign key on the other model points back at (`hasMany`
 * for a list, `hasOne` otherwise). `inverse` is the other end; a `belongsTo` may have none.
 */
export type RelationEnd =
  | {
      readonly kind: 'belongsTo'
      readonly field: DMMF.Field
      readonly inverse: DMMF.Field | undefined
    }
  | {
      readonly kind: 'manyToMany'
      readonly field: DMMF.Field
      readonly inverse: DMMF.Field
      readonly isSideA: boolean
    }
  | {
      readonly kind: 'hasMany' | 'hasOne'
      readonly field: DMMF.Field
      readonly inverse: DMMF.Field
    }

/**
 * A model's relation fields in declaration order. The other end is the one `backRelation` finds: on
 * the related model, of the same relation, pointing back at this model; another relation of the
 * same name between other models, or the field itself in a self-relation, is not it.
 */
export function relationEnds(model: DMMF.Model, models: readonly DMMF.Model[]) {
  return model.fields.flatMap((field): RelationEnd[] => {
    if (field.kind !== 'object') return []
    const inverse = backRelation(field, model, models)
    if (isForeignKeyField(field)) return [{ kind: 'belongsTo', field, inverse }]
    if (inverse === undefined) return []
    if (field.isList && inverse.isList) {
      return [{ kind: 'manyToMany', field, inverse, isSideA: isJoinSideA(field, model, inverse) }]
    }
    if (!isForeignKeyField(inverse)) return []
    return [{ kind: field.isList ? 'hasMany' : 'hasOne', field, inverse }]
  })
}

/**
 * Every implicit many-to-many join table once: `_<relation>`, between the model that sorts first
 * (column `A`) and the other. In the order the models declare an end of them, which is the order
 * the schema writers (Atlas, Drizzle, Kysely) put the tables in.
 */
export function implicitJoinTables(models: readonly DMMF.Model[]) {
  const pairs = models.flatMap((model) =>
    model.fields
      .filter((field) => isImplicitManyToMany(field, model, models))
      .map((field) => {
        const { left, right } = joinedModels(field, model)
        return { left, right, relationName: implicitRelationName(field, model) }
      }),
  )
  const seen = new Set<string>()
  return pairs.filter((pair) => {
    if (seen.has(pair.relationName)) return false
    seen.add(pair.relationName)
    return true
  })
}

/** An implicit many-to-many relation with both of its ends. */
export type ManyToMany = {
  readonly relationName: string
  /** The side join column `A` belongs to. */
  readonly a: { readonly model: DMMF.Model; readonly field: DMMF.Field }
  /** The side join column `B` belongs to. */
  readonly b: { readonly model: DMMF.Model; readonly field: DMMF.Field }
}

/**
 * Every implicit many-to-many relation once, in the order the models declare its `A` side. Prisma
 * keeps one in `_<relation>`, a row per pair in columns `A` and `B`. `A` holds the id of the model
 * whose name sorts first, and that model's relation field lists the `B` of its rows; in a
 * self-relation both columns hold the same model's ids, and the field whose name sorts first is
 * the one that lists `B`.
 */
export function manyToManyRelations(models: readonly DMMF.Model[]) {
  const modelByName = indexByName(models)
  return models.flatMap((model) =>
    model.fields
      .filter((field) => field.kind === 'object' && field.isList && !isForeignKeyField(field))
      .flatMap((field): ManyToMany[] => {
        const inverse = backRelation(field, model, models)
        const other = modelByName.get(field.type)
        if (other === undefined || inverse?.isList !== true) return []
        if (!isJoinSideA(field, model, inverse)) return []
        return [
          {
            relationName: implicitRelationName(field, model),
            a: { model, field },
            b: { model: other, field: inverse },
          },
        ]
      }),
  )
}
