import path from 'node:path'

import type { DMMF, GeneratorOptions } from '@prisma/generator-helper'
import { Effect } from 'effect'

import { emitRaw } from '../emit/index.js'
import { dbmlContent, erDiagramPng, erDiagramSvg } from '../generator/dbml.js'
import type { DiagramStyle } from '../generator/dbml.js'
import { erContent } from '../generator/mermaid-er.js'
import { parseSchema } from '../schema/index.js'
import { quotedList } from '../utils/literal/quoted.js'
import { getString, getStrings } from '../utils/prisma/config.js'
import { diagramStyle } from './diagram-style.js'
import { GeneratorConfigError } from './errors.js'
import { schemaFiles } from './schema-source.js'

/**
 * The four ways the ER model of a schema is written out, each with the options it reads: a
 * drawing takes its `theme` and its `wireStyle`, the two text formats nothing.
 *
 * The extension of each file picks one, so the file the caller names is the file they get: an
 * extension with no format behind it, and an option no chosen format reads, are both errors
 * rather than something silently ignored.
 */
const FORMATS = {
  '.md': {
    options: [],
    render: (datamodel: DMMF.Datamodel) => erContent(datamodel.models).join('\n'),
  },
  '.dbml': {
    options: [],
    render: (datamodel: DMMF.Datamodel) => dbmlContent(datamodel),
  },
  '.png': {
    options: ['theme', 'wireStyle'],
    render: (datamodel: DMMF.Datamodel, style: DiagramStyle) => erDiagramPng(datamodel, style),
  },
  '.svg': {
    options: ['theme', 'wireStyle'],
    render: (datamodel: DMMF.Datamodel, style: DiagramStyle) => erDiagramSvg(datamodel, style),
  },
} as const satisfies Record<
  string,
  {
    readonly options: readonly string[]
    /** A drawing is bytes; the two text formats are strings. `emitRaw` writes either. */
    readonly render: (datamodel: DMMF.Datamodel, style: DiagramStyle) => string | Uint8Array
  }
>

type Format = keyof typeof FORMATS

const EXTENSIONS = Object.keys(FORMATS).join(', ')

function isFormat(extension: string): extension is Format {
  return extension in FORMATS
}

/** What the chosen format accepts, as the sentence the error ends with. */
function accepts(options: readonly string[]) {
  return options.length === 0 ? 'takes no options' : `takes ${options.join(', ')}`
}

/** How a path ends, as the error says it: an extension in quotes, or nothing at all. */
function endsIn(name: string) {
  const extension = path.extname(name)
  return extension === '' ? 'nothing' : `"${extension}"`
}

/**
 * The files to write: the one `output` names, or every one `outputs` lists.
 *
 * Neither ever names a directory — each entry is a whole path, extension included — so the file
 * the caller writes is the file they get. A schema that wants the ER model in several formats
 * declares `Hekireki-ER` once and lists them in `outputs`, each resolved the way Prisma resolves
 * `output`: against the directory of the schema file that declares the block.
 */
function filesOf(options: GeneratorOptions, outputs: readonly string[] | undefined) {
  return Effect.gen(function* () {
    const value =
      options.generator.isCustomOutput === true ? options.generator.output?.value : undefined
    const output = value !== undefined && value !== null && value !== '' ? value : undefined
    if (output !== undefined && outputs !== undefined) {
      return yield* new GeneratorConfigError({
        message:
          'Hekireki-ER takes output or outputs, not both: output names one file, outputs lists several.',
      })
    }
    if (output !== undefined) {
      const extension = path.extname(output).toLowerCase()
      if (!isFormat(extension)) {
        return yield* new GeneratorConfigError({
          message: `output for Hekireki-ER has to name a file ending in ${EXTENSIONS}, not a directory; "${output}" ends in ${endsIn(output)}.`,
        })
      }
      return [{ file: output, extension }]
    }
    if (outputs === undefined) {
      return yield* new GeneratorConfigError({
        message: `output or outputs is required for Hekireki-ER: output names one file, outputs lists several, each ending in ${EXTENSIONS}.`,
      })
    }
    if (outputs.length === 0) {
      return yield* new GeneratorConfigError({
        message: 'outputs for Hekireki-ER has to name at least one file.',
      })
    }
    const base = path.dirname(options.generator.sourceFilePath)
    return yield* Effect.forEach(
      outputs,
      (name) => {
        const extension = path.extname(name).toLowerCase()
        if (!isFormat(extension)) {
          return new GeneratorConfigError({
            message: `outputs for Hekireki-ER has to name files ending in ${EXTENSIONS}; "${name}" ends in ${endsIn(name)}.`,
          })
        }
        return Effect.succeed({ file: path.resolve(base, name), extension })
      },
      { concurrency: 1 },
    )
  })
}

export function er(options: GeneratorOptions) {
  return Effect.gen(function* () {
    const config = options.generator.config
    const outputs = getStrings(config['outputs'])
    const files = yield* filesOf(options, outputs)
    // Every option belongs to a format, so the options a block may carry are the ones the
    // formats it writes read between them — and `outputs`, which picks those formats.
    const read = new Set<string>(outputs === undefined ? [] : ['outputs'])
    for (const { extension } of files) {
      for (const option of FORMATS[extension].options) read.add(option)
    }
    const unread = Object.keys(config).filter((name) => !read.has(name))
    if (unread.length > 0) {
      const extensions = [...new Set(files.map(({ extension }) => extension))]
      return yield* new GeneratorConfigError({
        message: `Hekireki-ER does not read ${quotedList(unread)} for ${
          extensions.length === 1
            ? `a ${extensions[0]} output`
            : `the ${extensions.join(', ')} outputs`
        }; ${extensions.map((extension) => `${extension} ${accepts(FORMATS[extension].options)}`).join(', ')}.`,
      })
    }
    const style = yield* diagramStyle(
      { theme: getString(config['theme']), wireStyle: getString(config['wireStyle']) },
      'Hekireki-ER',
    )
    return yield* Effect.forEach(
      files,
      ({ file, extension }) =>
        emitRaw(FORMATS[extension].render(options.dmmf.datamodel, style), path.dirname(file), file),
      { discard: true, concurrency: 1 },
    )
  })
}

/** What `erDiagram` of `hekireki/er` takes. */
export type ErDiagramOptions = {
  /**
   * The Prisma schema: the path of its file or of a directory of `.prisma` files, from the working
   * directory, or the schema's text.
   */
  readonly schema: string
  /**
   * How the ER model is written, by the extension `hekireki-er` takes for it: Mermaid in Markdown
   * (`md`), DBML (`dbml`), or a drawing (`svg`, `png`).
   */
  readonly format: 'md' | 'dbml' | 'svg' | 'png'
  /** The colours of a drawing; light when left out. */
  readonly theme?: 'light' | 'dark'
  /** How the wires of a drawing run; curved when left out. */
  readonly wireStyle?: 'curved' | 'orthogonal'
}

/**
 * What `hekireki-er` writes into a file of the format for a Prisma schema, for a caller that is
 * not `prisma generate`: the text of the two text formats and of an SVG, the bytes of a PNG. An
 * option the format does not read is refused, as the generator block refuses it.
 */
export function erDiagramContent(options: ErDiagramOptions) {
  return Effect.gen(function* () {
    const extension = `.${options.format}`
    if (!isFormat(extension)) {
      return yield* new GeneratorConfigError({
        message: `format for Hekireki-ER is one of ${Object.keys(FORMATS)
          .map((name) => name.slice(1))
          .join(', ')}; "${options.format}" is none of them.`,
      })
    }
    const read = new Set<string>(FORMATS[extension].options)
    const unread = (['theme', 'wireStyle'] as const).filter(
      (name) => options[name] !== undefined && !read.has(name),
    )
    if (unread.length > 0) {
      return yield* new GeneratorConfigError({
        message: `Hekireki-ER does not read ${quotedList(unread)} for the ${options.format} format; ${extension} ${accepts(FORMATS[extension].options)}.`,
      })
    }
    const style = yield* diagramStyle(
      { theme: options.theme, wireStyle: options.wireStyle },
      'Hekireki-ER',
    )
    const parsed = yield* parseSchema(yield* schemaFiles(options.schema))
    return FORMATS[extension].render(parsed.dmmf.datamodel, style)
  })
}
