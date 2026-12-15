import { Effect } from 'effect'

import type { DiagramStyle } from '../generator/dbml.js'
import { GeneratorConfigError } from './errors.js'

const WIRE_STYLES = ['curved', 'orthogonal'] as const

function isWireStyle(value: string): value is (typeof WIRE_STYLES)[number] {
  return WIRE_STYLES.some((style) => style === value)
}

/**
 * How a generator block asks for its drawings: `theme` (`light`, `dark`) and `wireStyle`
 * (`curved`, a smooth curve from field to field; `orthogonal`, straight runs along the grid, round
 * the cards). Left out, a drawing is light and curved. A `wireStyle` that is neither is refused,
 * rather than drawn as the other one.
 *
 * @param asked - the two options as the block gives them, each undefined when left out
 * @param generator - the generator's name, as the error says it
 */
export function diagramStyle(
  asked: { readonly theme: string | undefined; readonly wireStyle: string | undefined },
  generator: string,
): Effect.Effect<DiagramStyle, GeneratorConfigError> {
  const theme = asked.theme === 'dark' ? 'dark' : 'light'
  if (asked.wireStyle === undefined) return Effect.succeed({ theme })
  if (!isWireStyle(asked.wireStyle)) {
    return Effect.fail(
      new GeneratorConfigError({
        message: `wireStyle for ${generator} is ${WIRE_STYLES.map((style) => `"${style}"`).join(' or ')}; "${asked.wireStyle}" is neither.`,
      }),
    )
  }
  return Effect.succeed({ theme, wireStyle: asked.wireStyle })
}
