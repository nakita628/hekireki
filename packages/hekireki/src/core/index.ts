import { activerecord } from './activerecord.js'
import { ajv } from './ajv.js'
import { arktype } from './arktype.js'
import { atlas } from './atlas.js'
import { django } from './django.js'
import { docs } from './docs.js'
import { drizzle } from './drizzle.js'
import { ecto } from './ecto.js'
import { efcore } from './efcore.js'
import { effect } from './effect.js'
import { eloquent } from './eloquent.js'
import { er } from './er.js'
import { exposed } from './exposed.js'
import { gorm } from './gorm.js'
import { kysely } from './kysely.js'
import { openapi } from './openapi.js'
import { pydantic } from './pydantic.js'
import { seaOrm } from './sea-orm.js'
import { seed } from './seed.js'
import { sqlalchemy } from './sqlalchemy.js'
import { typebox } from './typebox.js'
import { valibot } from './valibot.js'
import { voidCloud } from './void.js'
import { zodOpenapiHono } from './zod-openapi-hono.js'
import { zod } from './zod.js'

/**
 * The `output` of a block that writes none: the directory of the file that declares the block.
 * Each generator names it to Prisma as its default, and `hekireki generate` resolves it as
 * Prisma does.
 */
export const DEFAULT_OUTPUT = '.'

/**
 * Every generator of the package, by what follows `hekireki-` in its provider, with the name
 * Prisma shows it under. `prisma generate` starts one through its shim in `src/bin`;
 * `hekireki generate` runs them in its own process.
 */
export const GENERATORS = {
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
