import * as z from 'zod'

const WireStyleSchema = z.enum(['curved', 'orthogonal']).meta({
  description: 'How the wires of the ER diagram run, stored in localStorage',
  example: 'curved',
})

export type WireStyle = z.infer<typeof WireStyleSchema>

export const WIRE_STYLE_KEY = 'hekireki-studio:wire-style'

/** Where the cards of a schema file's diagram were left. */
export function layoutStorageKey(schemaPath: string) {
  return `hekireki-studio:layout:${schemaPath}`
}

/** The wire style someone chose, or curved: what a drawing is when nobody chose. */
export function resolveWireStyle(stored: string | null) {
  const result = WireStyleSchema.safeParse(stored)
  return result.success ? result.data : 'curved'
}

export function nextWireStyle(wireStyle: WireStyle) {
  return wireStyle === 'curved' ? 'orthogonal' : 'curved'
}
