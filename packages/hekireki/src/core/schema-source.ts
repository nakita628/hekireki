import path from 'node:path'

import { Effect } from 'effect'

import { SchemaFileError } from '../schema/errors.js'
import { readSchemaFiles } from '../schema/index.js'
import type { SchemaFile } from '../schema/index.js'

/**
 * The files of the Prisma schema a function of `hekireki/void`, `hekireki/er` or `hekireki/docs`
 * is given: the file `schema` names or every `.prisma` file of the directory it names, from the
 * working directory, or `schema` itself where it is the schema's text.
 *
 * A schema's text has a block, and a line break; a path has neither. What a path fails with is
 * said without the command line's hint, which names a flag the caller has none of.
 */
export function schemaFiles(schema: string) {
  return /[{\n]/u.test(schema)
    ? Effect.succeed<readonly SchemaFile[]>([{ path: 'schema.prisma', content: schema }])
    : readSchemaFiles(path.resolve(schema)).pipe(
        Effect.mapError(
          (error) => new SchemaFileError({ message: error.message.split('\n')[0] ?? '' }),
        ),
      )
}
