import type { DMMF } from '@prisma/generator-helper'

import {
  dateTimeFields,
  dateTimeModule,
  ectoDateTypes,
  ectoInetType,
  ectoJsonType,
  ectoSchemas,
  hasInetField,
  hasJsonField,
} from '../helper/ecto.js'
import { makeSnakeCase } from '../utils/naming/case.js'

export function ectoSchemaFiles(
  models: readonly DMMF.Model[],
  app: string | string[],
  enums?: readonly DMMF.DatamodelEnum[],
  options: {
    readonly provider?: string
    readonly indexes?: readonly DMMF.Index[]
    readonly foreignKeyNames?: ReadonlyMap<string, string>
    readonly relationMode?: string
    readonly mysqlFlavor?: 'mysql' | 'mariadb'
  } = {},
) {
  const appName = Array.isArray(app) ? app.join('.') : app
  return [
    ...models.map((model) => ({
      fileName: `${makeSnakeCase(model.name)}.ex`,
      code: ectoSchemas([model], appName, models, enums, options),
    })),
    // The types a DateTime is kept in, written beside the schemas that name them.
    {
      fileName: 'prisma_date_time.ex',
      code: ectoDateTypes(
        appName,
        options.provider,
        new Set(
          models.flatMap((model) => dateTimeFields(model).map((field) => dateTimeModule(field))),
        ),
      ),
    },
    // The type a Json is kept in, likewise.
    {
      fileName: 'prisma_json.ex',
      code: models.some((model) => hasJsonField(model))
        ? ectoJsonType(appName, options.provider, options.mysqlFlavor)
        : '',
    },
    // The type an inet address is kept in, likewise.
    {
      fileName: 'prisma_inet.ex',
      code: models.some((model) => hasInetField(model)) ? ectoInetType(appName) : '',
    },
  ].filter((entry) => entry.code.trim().length > 0)
}
