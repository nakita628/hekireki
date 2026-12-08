import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { createStudioApp, missingAssetsMessage } from './app.js'
import { FORBIDDEN_HOST_MESSAGE } from './constants/index.js'
import { disconnectedDatabase, createStudioState } from './services/index.js'
import { loadSnapshot } from './usecases/index.js'

const dirs: string[] = []

const SCHEMA = `model User {
  id   Int    @id @default(autoincrement())
  name String
}
`

const reloadState = (state: ReturnType<typeof createStudioState>) =>
  Effect.runPromise(Effect.provide(loadSnapshot({ state }), NodeFileSystem.layer))

async function setup(options: { readonly schema?: string; readonly withIndex?: boolean } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-studio-'))
  dirs.push(dir)
  const schemaPath = path.join(dir, 'schema.prisma')
  writeFileSync(schemaPath, options.schema ?? SCHEMA)
  const staticDir = path.join(dir, 'static')
  if (options.withIndex ?? true) {
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Studio</title>')
  }
  const state = createStudioState({ schemaPath })
  await reloadState(state)
  const app = createStudioApp({
    state,
    staticDir: (options.withIndex ?? true) ? dir : staticDir,
    db: disconnectedDatabase({ reason: 'No database URL found.' }),
  })
  return { app, state, schemaPath, staticDir }
}

// A field of a JSON body; a list field as an array and an object field's keys, empty where the
// field is not one.
function fieldOf(json: unknown, key: string): unknown {
  return typeof json === 'object' && json !== null ? Reflect.get(json, key) : undefined
}

function listOf(json: unknown, key: string): unknown[] {
  const value = fieldOf(json, key)
  return Array.isArray(value) ? value : []
}

function keysOf(json: unknown, key: string): string[] {
  const value = fieldOf(json, key)
  return typeof value === 'object' && value !== null ? Object.keys(value) : []
}

/** The reader of a streamed response body, which an event stream always has. */
function readerOf(response: Response) {
  if (response.body === null) throw new Error('no body')
  return response.body.getReader()
}

function brokenError(schemaPath: string) {
  return `error: Type "Nope" is neither a built-in type, nor refers to another model, composite type, or enum.\n  -->  ${schemaPath}:2\n   | \n 1 | model User {\n 2 |   id Nope @id\n   | \n\nValidation Error Count: 1`
}

const json = (body: unknown) => ({
  method: 'PUT',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
})

describe('createStudioApp', () => {
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('serves the current snapshot at /api/schema', async () => {
    const { app, state } = await setup()
    const response = await app.request('/api/schema')
    expect(response.status).toBe(200)
    expect(await response.json()).toStrictEqual(state.snapshot())
  })

  it('keeps the last valid schema and reports the error after a broken reload', async () => {
    const { app, state, schemaPath } = await setup()
    const good = state.snapshot()
    writeFileSync(schemaPath, 'model User {\n  id Nope @id\n}\n')
    const reload = await app.request('/api/schema/reload', { method: 'POST' })
    expect(reload.status).toBe(200)
    expect(await reload.json()).toStrictEqual({
      schema: good.schema,
      error: brokenError(schemaPath),
      diagnostics: [
        {
          path: schemaPath,
          range: { start: { line: 1, character: 5 }, end: { line: 1, character: 9 } },
          message:
            'Type "Nope" is neither a built-in type, nor refers to another model, composite type, or enum.',
          severity: 'error',
        },
      ],
      updatedAt: state.snapshot().updatedAt,
      files: [{ path: schemaPath, content: 'model User {\n  id Nope @id\n}\n' }],
    })
  })

  it('writes a loaded schema file back to disk and reloads', async () => {
    const { app, state, schemaPath } = await setup()
    const next = `${SCHEMA}\nmodel Post {\n  id Int @id\n}\n`
    const response = await app.request(
      '/api/schema/files',
      json({ path: schemaPath, content: next }),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toStrictEqual(state.snapshot())
    expect(readFileSync(schemaPath, 'utf8')).toBe(next)
    expect(state.snapshot().schema?.models.map((m) => m.name)).toStrictEqual(['User', 'Post'])
  })

  it('answers problem+json for unknown files and invalid bodies', async () => {
    const { app } = await setup()
    const unknown = await app.request(
      '/api/schema/files',
      json({ path: '/etc/passwd', content: 'x' }),
    )
    expect(unknown.status).toBe(404)
    expect(unknown.headers.get('content-type')).toBe('application/problem+json')
    expect(await unknown.json()).toStrictEqual({
      type: '/problems/not-found',
      title: 'Not Found',
      status: 404,
      detail: 'Unknown schema file "/etc/passwd". Only the files Studio loaded can be written.',
      instance: '/api/schema/files',
    })
    const malformed = await app.request('/api/schema/files', json({ path: 1 }))
    expect(malformed.status).toBe(422)
    expect(await malformed.json()).toStrictEqual({
      type: '/problems/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'The request failed validation. See `errors` for the offending fields.',
      instance: '/api/schema/files',
      errors: [
        { field: 'path', message: 'Path must be a non-empty string' },
        { field: 'content', message: 'Schema text must be a string' },
      ],
    })
  })

  it('reports the database status and answers 503 for data requests while disconnected', async () => {
    const { app } = await setup()
    const status = await app.request('/api/db')
    expect(await status.json()).toStrictEqual({
      connected: false,
      dialect: null,
      url: null,
      source: null,
      error: 'No database URL found.',
    })
    const rows = await app.request('/api/db/rows/User')
    expect(rows.status).toBe(503)
    expect(await rows.json()).toStrictEqual({
      type: '/problems/service-unavailable',
      title: 'Service Unavailable',
      status: 503,
      detail: 'No database URL found.',
      instance: '/api/db/rows/User',
    })
    const missing = await app.request('/api/db/rows/Nope')
    expect(missing.status).toBe(404)
    const counts = await app.request('/api/db/counts')
    expect(counts.status).toBe(503)
    const sql = await app.request('/api/db/sql', { ...json({ sql: 'select 1' }), method: 'POST' })
    expect(sql.status).toBe(503)
  })

  it('analyzes SQL against the schema models while no database is connected', async () => {
    const { app } = await setup()
    const response = await app.request('/api/db/analyze', {
      ...json({ sql: 'SELECT id, nmae FROM User WHERE id = ?' }),
      method: 'POST',
    })
    expect(response.status).toBe(200)
    const body: unknown = await response.json()
    const statement = listOf(body, 'statements')[0]
    expect(statement).toStrictEqual({
      kind: 'select',
      text: 'SELECT id, nmae FROM User WHERE id = ?',
      range: {
        start: 0,
        end: 38,
      },
      nodes: [
        {
          id: 'n1',
          kind: 'table',
          label: 'User',
          details: [],
          range: {
            start: 21,
            end: 25,
          },
          scope: 'main',
          columns: [
            {
              name: 'id',
              dataType: 'INTEGER',
              used: true,
            },
            {
              name: 'name',
              dataType: 'TEXT',
              used: false,
            },
          ],
        },
        {
          id: 'n2',
          kind: 'filter',
          label: 'WHERE',
          details: ['id = ?'],
          range: {
            start: 32,
            end: 38,
          },
          scope: 'main',
          columns: [],
        },
        {
          id: 'n3',
          kind: 'project',
          label: 'SELECT',
          details: ['id', 'nmae'],
          range: {
            start: 7,
            end: 15,
          },
          scope: 'main',
          columns: [
            {
              name: 'id',
              dataType: 'INTEGER',
              used: true,
            },
            {
              name: 'nmae',
              dataType: null,
              used: true,
            },
          ],
        },
      ],
      edges: [
        {
          id: 'n1->n2:0',
          source: 'n1',
          target: 'n2',
          label: null,
          kind: 'flow',
        },
        {
          id: 'n2->n3:1',
          source: 'n2',
          target: 'n3',
          label: null,
          kind: 'flow',
        },
      ],
      tables: [
        {
          nodeId: 'n1',
          name: 'User',
          alias: null,
          scope: 'main',
          known: true,
          columnsUsed: ['id'],
          range: {
            start: 21,
            end: 25,
          },
        },
      ],
      columns: [
        {
          name: 'id',
          expression: 'id',
          dataType: 'INTEGER',
          tsType: 'number',
          nullable: false,
          sources: [
            {
              table: 'User',
              column: 'id',
            },
          ],
        },
        {
          name: 'nmae',
          expression: 'nmae',
          dataType: null,
          tsType: 'unknown',
          nullable: null,
          sources: [],
        },
      ],
      parameters: [
        {
          index: 1,
          placeholder: '?',
          dataType: 'INTEGER',
          tsType: 'number',
          nullable: false,
          context: 'id = ?',
        },
      ],
      diagnostics: [
        {
          severity: 'warning',
          message: 'Unknown column "nmae"',
          range: {
            start: 11,
            end: 15,
          },
        },
      ],
      rowType: '{ id: number; nmae: unknown }',
      paramsType: '[number]',
    })
  })

  it('publishes the OpenAPI document', async () => {
    const { app } = await setup()
    const response = await app.request('/api/openapi.json')
    expect(response.status).toBe(200)
    const body: unknown = await response.json()
    const paths = keysOf(body, 'paths')
    expect(new Set(paths)).toStrictEqual(
      new Set([
        '/api/client',
        '/api/client/analyze',
        '/api/client/check',
        '/api/client/complete',
        '/api/client/complete/detail',
        '/api/client/format',
        '/api/client/hover',
        '/api/client/preview',
        '/api/client/run',
        '/api/client/signature',
        '/api/db',
        '/api/db/analyze',
        '/api/db/counts',
        '/api/db/explain',
        '/api/docs',
        '/api/migrate',
        '/api/migrate/apply',
        '/api/migrate/backups',
        '/api/migrate/backups/restore',
        '/api/migrate/baseline',
        '/api/migrate/decisions',
        '/api/migrate/deploy',
        '/api/migrate/diff',
        '/api/migrate/migrations',
        '/api/migrate/migrations/{migrationName}',
        '/api/migrate/migrations/applied',
        '/api/migrate/migrations/rolled-back',
        '/api/migrate/plan',
        '/api/migrate/rehearse',
        '/api/migrate/tables',
        '/api/db/rows/{modelName}',
        '/api/db/sql',
        '/api/prisma/complete',
        '/api/prisma/format',
        '/api/prisma/hover',
        '/api/prisma/definition',
        '/api/prisma/rename',
        '/api/prisma/code-actions',
        '/api/prisma/lint',
        '/api/prisma/symbols',
        '/api/prisma/references',
        '/api/schema',
        '/api/schema/events',
        '/api/schema/files',
        '/api/schema/reload',
      ]),
    )
  })

  it('streams a ready event on /api/schema/events', async () => {
    const { app, state } = await setup()
    const response = await app.request('/api/schema/events')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    const reader = readerOf(response)
    const chunk = await reader.read()
    await reader.cancel()
    expect(new TextDecoder().decode(chunk.value)).toBe(
      `event: ready\ndata: ${state.snapshot().updatedAt}\n\n`,
    )
  })

  it('streams a change event after a reload', async () => {
    const { app, state, schemaPath } = await setup()
    const response = await app.request('/api/schema/events')
    const reader = readerOf(response)
    await reader.read()
    writeFileSync(schemaPath, `${SCHEMA}\nmodel Post {\n  id Int @id\n}\n`)
    const next = await reloadState(state)
    const chunk = await reader.read()
    await reader.cancel()
    expect(new TextDecoder().decode(chunk.value)).toBe(`event: change\ndata: ${next.updatedAt}\n\n`)
  })

  it('rejects API requests addressed to a non-loopback host', async () => {
    const { app } = await setup()
    const response = await app.request('http://evil.example:5555/api/schema')
    expect(response.status).toBe(403)
    expect(await response.text()).toBe(FORBIDDEN_HOST_MESSAGE)
    const loopback = await app.request('http://127.0.0.1:5555/api/schema')
    expect(loopback.status).toBe(200)
  })

  it('serves index.html at / and for every client route, but not for unknown API paths', async () => {
    const { app } = await setup()
    const response = await app.request('/')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<!doctype html><title>Studio</title>')
    const docs = await app.request('/docs')
    expect(docs.status).toBe(200)
    expect(await docs.text()).toBe('<!doctype html><title>Studio</title>')
    const model = await app.request('/models/User?tab=fields')
    expect(model.status).toBe(200)
    const missing = await app.request('/api/nope')
    expect(missing.status).toBe(404)
  })

  it('explains how to restore missing studio assets', async () => {
    const { app, staticDir } = await setup({ withIndex: false })
    const response = await app.request('/')
    expect(response.status).toBe(500)
    const text = await response.text()
    expect(text).toBe(missingAssetsMessage(staticDir))
  })
})
