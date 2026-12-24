import type { DMMF } from '@prisma/generator-helper'

import type { Cardinality, RelationOrigin } from '../../types/index.js'
import { parseRelation } from '../annotation/index.js'
import { backRelation, isForeignKeyField, manyToManyRelations } from './relation.js'

type ERRelation = {
  /** The `@relation` name the relation carries, when it has one. */
  readonly name: string | null
  readonly from: {
    readonly model: string
    readonly field: string
    readonly cardinality: Cardinality
  }
  readonly to: {
    readonly model: string
    readonly field: string
    readonly cardinality: Cardinality
  }
  readonly identifying: boolean
  readonly origin: RelationOrigin
}

function isCardinality(value: string | undefined): value is Cardinality {
  return value === 'zero-one' || value === 'one' || value === 'zero-many' || value === 'many'
}

/** What tells one relation of an ER diagram from another: its two ends, `User.id->Post.authorId`. */
export function erKey(relation: {
  readonly from: { readonly model: string; readonly field: string }
  readonly to: { readonly model: string; readonly field: string }
}) {
  return `${relation.from.model}.${relation.from.field}->${relation.to.model}.${relation.to.field}`
}

function childCardinality(inverse: DMMF.Field | undefined): Cardinality {
  if (inverse?.isList === true) return 'zero-many'
  return inverse?.isRequired === true ? 'one' : 'zero-one'
}

/** The relation of each foreign key: from the model it points at to the one that holds it. */
export function inferredERRelations(models: readonly DMMF.Model[]) {
  return models.flatMap((model) =>
    model.fields
      .filter((field) => isForeignKeyField(field))
      .map((field) => {
        const toModel = model.name
        const fromModel = field.type
        const toField = field.relationFromFields[0] ?? ''
        const fromField = field.relationToFields?.[0] ?? 'id'

        const inverseField = backRelation(field, model, models)

        // The parent end answers "how many parents does one child row have?": exactly one, or
        // none when the foreign key is nullable.
        const fromCardinality: Cardinality = field.isRequired ? 'one' : 'zero-one'
        // The child end answers "how many children does one parent row have?". A list back
        // relation has no lower bound in Prisma, so it is always zero or many; a one-to-one back
        // relation carries its own optionality.
        const toCardinality = childCardinality(inverseField)

        return {
          name: field.relationName ?? null,
          from: { model: fromModel, field: fromField, cardinality: fromCardinality },
          to: { model: toModel, field: toField, cardinality: toCardinality },
          identifying: true,
          origin: 'inferred',
        } as const
      }),
  )
}

/** The relations the models' `/// @relation` lines describe, which need no foreign key. */
export function annotatedERRelations(models: readonly { readonly documentation?: string }[]) {
  return models.flatMap((model) =>
    (model.documentation ?? '').split('\n').flatMap((line) => {
      const relation = parseRelation(line)
      if (relation === null) return []
      const [fromCard, toCard] = relation.type.split('-to-')
      if (!isCardinality(fromCard) || !isCardinality(toCard)) return []
      return [
        {
          name: null,
          from: { model: relation.fromModel, field: relation.fromField, cardinality: fromCard },
          to: { model: relation.toModel, field: relation.toField, cardinality: toCard },
          identifying: true,
          origin: 'annotated',
        } as const,
      ]
    }),
  )
}

/**
 * The implicit many-to-many relations: both ends are lists without `@relation(fields:)`, so Prisma
 * keeps the pairs in a join table of its own. Each is there once, from its side `A`, so the order
 * the models are declared in does not matter.
 */
export function implicitManyToManyERRelations(models: readonly DMMF.Model[]) {
  return manyToManyRelations(models).map(
    ({ a, b }) =>
      ({
        name: a.field.relationName ?? null,
        from: { model: a.model.name, field: a.field.name, cardinality: 'zero-many' },
        to: { model: b.model.name, field: b.field.name, cardinality: 'zero-many' },
        identifying: false,
        origin: 'implicit-many-to-many',
      }) as const,
  )
}

/**
 * Merges inferred (physical FK) and annotated (`/// @relation`) relations into a single
 * render-agnostic list consumed by the Mermaid and DBML generators. Inferred relations seed the
 * order; an annotation for the same pair overwrites the entry's cardinality in place while keeping
 * `origin: 'inferred'` and the relation name (a physical FK still exists); annotation-only pairs
 * (no FK) append at the end with `origin: 'annotated'`. Duplicate annotations are last-wins.
 */
export function mergeERRelations(models: readonly DMMF.Model[]): readonly ERRelation[] {
  const inferred = inferredERRelations(models)
  const annotated = annotatedERRelations(models)
  const inferredByKey = new Map(inferred.map((r) => [erKey(r), r] as const))

  const merged = new Map<string, ERRelation>([
    ...inferred.map((r) => [erKey(r), r] as const),
    ...annotated.map((r) => {
      const physical = inferredByKey.get(erKey(r))
      return [
        erKey(r),
        physical !== undefined ? ({ ...r, name: physical.name, origin: 'inferred' } as const) : r,
      ] as const
    }),
  ])

  return [...merged.values()]
}

/** Every relation an ER diagram draws: foreign keys, `/// @relation` and implicit many-to-many. */
export function erRelations(models: readonly DMMF.Model[]): readonly ERRelation[] {
  return [...mergeERRelations(models), ...implicitManyToManyERRelations(models)]
}
