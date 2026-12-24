import { relationFieldsOf } from '../utils/index.js'

/** A model as the schema of its relations is written from it. */
type RelatedModel = {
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
}

/** The relation fields of a model, as the property each one is on the model's schema. */
export function relationProps(model: {
  readonly fields: readonly {
    readonly name: string
    readonly type: string
    readonly kind: string
    readonly isList: boolean
  }[]
}) {
  return relationFieldsOf(model).map((field) => ({
    key: field.name,
    targetModel: field.type,
    isMany: field.isList,
  }))
}

/**
 * The schemas with the relations of the models, one a model, a blank line between them; a model that
 * `makeRelations` writes none for is left out.
 *
 * @param dmmf - The schema as DMMF.
 * @param includeType - Whether each schema's type is exported beside it.
 * @param makeRelations - Writes the schema of one model with its relations, or gives null for one
 *   without any.
 * @returns The code of the schemas.
 */
export function makeRelationsOnly(
  dmmf: { readonly datamodel: { readonly models: readonly RelatedModel[] } },
  includeType: boolean,
  makeRelations: (
    model: RelatedModel,
    relProps: ReturnType<typeof relationProps>,
    options: { readonly includeType: boolean },
  ) => string | null,
) {
  return dmmf.datamodel.models
    .map((model) => makeRelations(model, relationProps(model), { includeType }))
    .filter(Boolean)
    .join('\n\n')
}
