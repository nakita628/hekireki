import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createServer } from 'vite-plus'
import { describe, expect, it } from 'vite-plus/test'

describe('the dev server of vite.studio.config.ts', () => {
  it('hands the page and the API to the app, and keeps the sources of the client', async () => {
    // A cache of its own: the one in node_modules belongs to the `pnpm dev` that may be running.
    const cacheDir = mkdtempSync(path.join(tmpdir(), 'hekireki-studio-dev-'))
    const server = await createServer({
      configFile: path.resolve(import.meta.dirname, '../../vite.studio.config.ts'),
      cacheDir,
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0 },
    })
    try {
      await server.listen()
      const answers = await Promise.all(
        ['/docs', '/api/schema', '/main.tsx', '/__open-in-editor'].map(async (at) => {
          const response = await fetch(new URL(at, server.resolvedUrls?.local[0]))
          return { status: response.status, type: response.headers.get('content-type') }
        }),
      )
      expect(answers).toStrictEqual([
        { status: 200, type: 'text/html; charset=UTF-8' },
        { status: 200, type: 'application/json' },
        { status: 200, type: 'text/javascript' },
        // What Vite's error overlay calls to open a file, refused for want of one.
        { status: 500, type: null },
      ])
    } finally {
      await server.close()
      rmSync(cacheDir, { recursive: true, force: true })
    }
  }, 120_000)
})
