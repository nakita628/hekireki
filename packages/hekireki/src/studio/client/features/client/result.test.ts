import { describe, expect, it } from 'vite-plus/test'

import { bindable, problemMessage, sentOf } from './result.js'

describe('sentOf', () => {
  it('names the statements of a run as the result pane does', () => {
    const run = { queries: ['SELECT 1'], durationMs: 3, result: [] }
    expect(sentOf(run)).toStrictEqual({
      statements: ['SELECT 1'],
      durationMs: 3,
    })
  })
})

describe('bindable', () => {
  it('keeps what an address can carry, and writes the rest as JSON', () => {
    expect(
      ['a', 1, true, null, undefined, { at: 1 }, [1, 2]].map((value) => bindable(value)),
    ).toStrictEqual(['a', 1, true, null, null, '{"at":1}', '[1,2]'])
  })
})

describe('problemMessage', () => {
  it('reads the detail of the problem body the client kept on the error', () => {
    const problem = { type: '/problems/validation-failed', detail: 'Unknown argument `nope`.' }
    expect(
      problemMessage(
        Object.assign(new Error('422 Unprocessable Entity'), { detail: { data: problem } }),
      ),
    ).toBe('Unknown argument `nope`.')
    expect(
      problemMessage(
        Object.assign(new Error('503 Service Unavailable'), {
          detail: { data: JSON.stringify({ detail: 'No database is connected.' }) },
        }),
      ),
    ).toBe('No database is connected.')
    expect(problemMessage(new Error('Failed to fetch'))).toBe('Failed to fetch')
    // A body that is not JSON (a proxy's HTML page) leaves the status line.
    expect(
      problemMessage(
        Object.assign(new Error('502 Bad Gateway'), {
          detail: { data: '<html>Bad Gateway</html>' },
        }),
      ),
    ).toBe('502 Bad Gateway')
    expect(problemMessage('nope')).toBe('The query could not be run.')
  })
})
