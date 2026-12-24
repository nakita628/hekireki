import { Data, Effect } from 'effect'

/** The generator block in schema.prisma is missing or names something the generator cannot use. */
export class GeneratorConfigError extends Data.TaggedError('GeneratorConfigError')<{
  readonly message: string
}> {}

/**
 * Refuses a schema the generator found problems with, each on a line of its own; lets one without
 * any through.
 *
 * @param refusal - who refuses it and why, `Hekireki-GORM cannot write this schema`
 * @param problems - what is wrong, a sentence each
 */
export function refuseProblems(refusal: string, problems: readonly string[]) {
  return problems.length === 0
    ? Effect.void
    : Effect.fail(
        new GeneratorConfigError({
          message: `${refusal}:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
        }),
      )
}

/** The project has no query compiler hekireki can load, or it refused the schema. */
export class QueryCompilerError extends Data.TaggedError('QueryCompilerError')<{
  readonly message: string
}> {}

/** Hono Takibi is not installed, or refused the document or the files it was to write. */
export class HonoTakibiError extends Data.TaggedError('HonoTakibiError')<{
  readonly message: string
}> {}
