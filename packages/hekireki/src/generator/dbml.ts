import type { DMMF } from '@prisma/generator-helper'
import { renderPng, renderSvg } from 'er-chart'
import type { DiagramTheme, WireStyle } from 'er-chart'

import { annotatedDbmlRefs, makeEnums, makeRelations, makeTables } from '../helper/dbml.js'
import { makeSchema } from '../studio/server/domain/schema.js'

/** The schema as DBML, named as the database names it: every `@map` / `@@map` applied. */
export function dbmlContent(datamodel: DMMF.Datamodel) {
  const tables = makeTables(datamodel.models, datamodel.enums)
  const enums = makeEnums(datamodel.enums)
  const refs = makeRelations(datamodel.models)
  const logicalRefs = annotatedDbmlRefs(datamodel.models)

  return [...enums, ...tables, ...refs, ...logicalRefs].join('\n\n')
}

type DiagramSchema = ReturnType<typeof makeSchema>

/** How a drawing is drawn: its colours, and how its wires run. Light and curved when left out. */
export type DiagramStyle = {
  readonly theme?: DiagramTheme
  readonly wireStyle?: WireStyle
}

function schemaOf(datamodel: DMMF.Datamodel) {
  return makeSchema({ dmmf: { datamodel }, files: [], provider: null, blocks: [] })
}

/** The ER diagram as Studio draws it, laid out automatically, as an SVG document. */
export function erDiagramSvg(datamodel: DMMF.Datamodel, style: DiagramStyle = {}) {
  return schemaSvg(schemaOf(datamodel), style)
}

/**
 * Draws a schema as Studio holds it, laid out automatically, as an SVG document. The drawing is
 * er-chart's, the one Studio's canvas shows.
 *
 * @param schema - the models, relations and enums to draw
 * @param style - the colour scheme, light by default, and how the wires run, curved by default
 * @returns the SVG document
 */
export function schemaSvg(
  schema: Pick<DiagramSchema, 'models' | 'relations' | 'enums'>,
  style: DiagramStyle = {},
) {
  return renderSvg({
    models: schema.models,
    relations: schema.relations,
    enums: schema.enums,
    ...style,
  })
}

/**
 * The part of a schema around one model: the model, the models a relation joins it to, the
 * relations that touch it, and the enums those models hold. What the model's own diagram draws.
 *
 * @param schema - the whole schema, as Studio holds it
 * @param model - the model's name
 * @returns the same shape, cut down to the model's neighbourhood
 */
export function neighborhood(schema: DiagramSchema, model: string) {
  const relations = schema.relations.filter(
    (relation) => relation.from.model === model || relation.to.model === model,
  )
  const names = new Set([model, ...relations.flatMap((r) => [r.from.model, r.to.model])])
  const models = schema.models.filter((m) => names.has(m.name))
  const held = new Set(
    models.flatMap((m) => m.fields.filter((f) => f.kind === 'enum').map((f) => f.type)),
  )
  return { models, relations, enums: schema.enums.filter((e) => held.has(e.name)) }
}

/**
 * The ER diagram as Studio draws it, rasterised to PNG at 2x. er-chart swaps the font stacks for
 * the ones that put CJK first: its rasteriser draws no text at all for a family that lacks the
 * glyphs, where the browser the SVG is written for falls back a glyph at a time.
 */
export function erDiagramPng(datamodel: DMMF.Datamodel, style: DiagramStyle = {}): Uint8Array {
  const schema = schemaOf(datamodel)
  return renderPng({
    models: schema.models,
    relations: schema.relations,
    enums: schema.enums,
    ...style,
  })
}
