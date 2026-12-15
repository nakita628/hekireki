import { layer as nodeFileSystemLayer } from '@effect/platform-node/NodeFileSystem'
import pkg from '@prisma/generator-helper'
import type { GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'
import type { FileSystem } from 'effect'

import { activerecord } from '../core/activerecord.js'
import { ajv } from '../core/ajv.js'
import { arktype } from '../core/arktype.js'
import { atlas } from '../core/atlas.js'
import { django } from '../core/django.js'
import { docs } from '../core/docs.js'
import { drizzle } from '../core/drizzle.js'
import { ecto } from '../core/ecto.js'
import { efcore } from '../core/efcore.js'
import { effect } from '../core/effect.js'
import { eloquent } from '../core/eloquent.js'
import { er } from '../core/er.js'
import { exposed } from '../core/exposed.js'
import { gorm } from '../core/gorm.js'
import { kysely } from '../core/kysely.js'
import { openapi } from '../core/openapi.js'
import { pydantic } from '../core/pydantic.js'
import { seaOrm } from '../core/sea-orm.js'
import { seed } from '../core/seed.js'
import { sqlalchemy } from '../core/sqlalchemy.js'
import { typebox } from '../core/typebox.js'
import { valibot } from '../core/valibot.js'
import { voidCloud } from '../core/void.js'
import { zodOpenapiHono } from '../core/zod-openapi-hono.js'
import { zod } from '../core/zod.js'

const GENERATORS = {
  activerecord: { prettyName: 'Hekireki-ActiveRecord', handler: activerecord },
  ajv: { prettyName: 'Hekireki-AJV', handler: ajv },
  arktype: { prettyName: 'Hekireki-ArkType', handler: arktype },
  atlas: { prettyName: 'Hekireki-Atlas', handler: atlas },
  // One ER model, four renderings, picked by the extension of each file in `output` / `outputs`.
  er: { prettyName: 'Hekireki-ER', handler: er },
  django: { prettyName: 'Hekireki-Django', handler: django },
  // The schema's docs: a README of every model with its SQL and queries, and the diagrams it shows.
  docs: { prettyName: 'Hekireki-Docs', handler: docs },
  drizzle: { prettyName: 'Hekireki-Drizzle', handler: drizzle },
  ecto: { prettyName: 'Hekireki-Ecto', handler: ecto },
  effect: { prettyName: 'Hekireki-Effect', handler: effect },
  efcore: { prettyName: 'Hekireki-EFCore', handler: efcore },
  eloquent: { prettyName: 'Hekireki-Eloquent', handler: eloquent },
  exposed: { prettyName: 'Hekireki-Exposed', handler: exposed },
  gorm: { prettyName: 'Hekireki-GORM', handler: gorm },
  kysely: { prettyName: 'Hekireki-Kysely', handler: kysely },
  openapi: { prettyName: 'Hekireki-OpenAPI', handler: openapi },
  pydantic: { prettyName: 'Hekireki-Pydantic', handler: pydantic },
  'sea-orm': { prettyName: 'Hekireki-SeaORM', handler: seaOrm },
  // Not a code target: the schema module hekireki.config.ts types its seed rules against.
  seed: { prettyName: 'Hekireki-Seed', handler: seed },
  sqlalchemy: { prettyName: 'Hekireki-SQLAlchemy', handler: sqlalchemy },
  typebox: { prettyName: 'Hekireki-TypeBox', handler: typebox },
  valibot: { prettyName: 'Hekireki-Valibot', handler: valibot },
  // Drizzle tables as a Void project reads them, from the modules Void hands drizzle-orm out as.
  void: { prettyName: 'Hekireki-Void', handler: voidCloud },
  zod: { prettyName: 'Hekireki-Zod', handler: zod },
  // The OpenAPI document of the CRUD, and the Hono app Hono Takibi's template makes of it.
  'zod-openapi-hono': { prettyName: 'Hekireki-ZodOpenAPIHono', handler: zodOpenapiHono },
} as const

export function registerGenerator(name: keyof typeof GENERATORS) {
  const { prettyName, handler } = GENERATORS[name]
  // Each generator fails in errors of its own; what Prisma is handed is the message of any of them.
  const generate: (
    options: GeneratorOptions,
  ) => Effect.Effect<unknown, { readonly message: string }, FileSystem.FileSystem> = handler
  pkg.generatorHandler({
    onManifest() {
      return { defaultOutput: '.', prettyName }
    },
    onGenerate(options) {
      return Effect.runPromise(
        generate(options).pipe(
          Effect.mapError((error) => new Error(error.message)),
          Effect.provide(nodeFileSystemLayer),
        ),
      )
    },
  })
}
