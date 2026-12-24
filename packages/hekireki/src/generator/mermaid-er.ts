import type { DMMF } from '@prisma/generator-helper'

import { erRelationLine, modelInfo } from '../helper/mermaid-er.js'
import { erRelations } from '../utils/prisma/er-relation.js'

const ER_HEADER = ['```mermaid', 'erDiagram'] as const
const ER_FOOTER = ['```'] as const

export function erContent(models: readonly DMMF.Model[]) {
  const resolveName = (model: string) => models.find((m) => m.name === model)?.dbName ?? model
  const relations = erRelations(models).map((relation) => erRelationLine(relation, resolveName))
  const modelInfos = models.flatMap((model) => modelInfo(model))
  return [...ER_HEADER, ...relations, ...modelInfos, ...ER_FOOTER]
}
