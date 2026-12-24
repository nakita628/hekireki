import path from 'node:path'

import { NodeFileSystem } from '@effect/platform-node'
import devServer, { defaultOptions } from '@hono/vite-dev-server'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { Effect, Exit, Scope } from 'effect'
import { defineConfig } from 'vite-plus'
import type { Plugin } from 'vite-plus'

import { openStudioApp } from './src/studio/index.js'

const STUDIO = path.resolve(import.meta.dirname, 'src/studio')
const OUT_DIR = path.resolve(import.meta.dirname, 'dist/studio')

/**
 * The app of `hekireki studio` for `vp dev`: Vite serves the client's sources and hands it the
 * rest, the page and /api. HEKIREKI_SCHEMA overrides the schema it opens (default: the example
 * schema); HEKIREKI_DATABASE_URL connects it to a database.
 */
function studio() {
  const scope = Scope.makeUnsafe()
  // Opened by the first request, so a build opens nothing.
  const opened = Effect.runSync(
    Effect.cached(
      openStudioApp({
        schemaPath: path.resolve(
          process.env.HEKIREKI_SCHEMA ??
            path.join(import.meta.dirname, '../../example/schema.prisma'),
        ),
        databaseUrl: process.env.HEKIREKI_DATABASE_URL ?? null,
      }).pipe(
        Effect.map(({ app }) => ({ fetch: async (request: Request) => app.fetch(request) })),
        Scope.provide(scope),
        Effect.provide(NodeFileSystem.layer),
      ),
    ),
  )
  return devServer({
    // Not `entry`, which Vite would run itself: it cannot run the CommonJS packages Studio takes
    // from a project (`pg`, `typescript`). As part of this config the app runs in Node, and an
    // edit to it starts Vite again.
    loadModule: async () => Effect.runPromise(opened),
    // Vite's own, too: a file named in the error overlay opens in the editor.
    exclude: [...defaultOptions.exclude, /^\/__open-in-editor/u],
    adapter: { onServerClose: async () => Effect.runPromise(Scope.close(scope, Exit.void)) },
  })
}

const MONACO_CHUNK = 'monaco'
// er-chart in the browser is one WebAssembly module carried inside its JavaScript: the pages that
// draw the ER diagram load it, and there is nothing in it to split.
const ER_CHART_CHUNK = 'er-chart'
const WHOLE_CHUNKS = new Set([MONACO_CHUNK, ER_CHART_CHUNK])

/** The size past which a chunk slows the first visit to a page down (Vite's default). */
const CHUNK_SIZE_LIMIT = 500 * 1024

/**
 * The build's chunk size warning for every chunk but the two that are whole by nature: the Monaco
 * core, which loads only with the editor pages, and er-chart's WebAssembly module, which loads
 * only with the pages that draw the ER diagram.
 */
function chunkSizeWarning(): Plugin {
  return {
    name: 'hekireki-chunk-size',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || WHOLE_CHUNKS.has(chunk.name)) continue
        const size = Buffer.byteLength(chunk.code)
        if (size > CHUNK_SIZE_LIMIT) {
          this.warn(
            `${chunk.fileName} is ${Math.round(size / 1024)} kB, over ${CHUNK_SIZE_LIMIT / 1024} kB: split it with a dynamic import() or a codeSplitting group.`,
          )
        }
      }
    },
  }
}

export default defineConfig({
  root: STUDIO,
  plugins: [
    // File-based routes under src/studio/routes → routeTree.gen.ts (imported relatively).
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routesDirectory: path.join(STUDIO, 'routes'),
      generatedRouteTree: path.join(STUDIO, 'routeTree.gen.ts'),
      quoteStyle: 'single',
      semicolons: false,
    }),
    tailwindcss(),
    react(),
    studio(),
    chunkSizeWarning(),
  ],
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    assetsDir: 'static',
    // Monaco's own warning is replaced by the plugin below, which keeps it for every other chunk.
    chunkSizeWarningLimit: Number.POSITIVE_INFINITY,
    rolldownOptions: {
      // There is no index.html: the page (src/studio/index.tsx) links these two by name.
      input: {
        main: path.join(STUDIO, 'main.tsx'),
        style: path.join(STUDIO, 'styles.css'),
      },
      output: {
        entryFileNames: 'static/[name].js',
        assetFileNames: 'static/[name][extname]',
        codeSplitting: {
          // The Monaco core in one chunk of a known name: the two editor pages load it, nothing
          // else does, and it cannot be cut further — its services register themselves in module
          // order, and split across chunks the editor fails to start (`serviceIds` of undefined).
          groups: [
            // Every page imports this helper of Vite's, which would otherwise land in the Monaco
            // chunk and have every page load it.
            { name: 'preload-helper', test: /vite[\\/]preload-helper/u },
            { name: MONACO_CHUNK, test: /node_modules[\\/]monaco-editor[\\/]/u },
            { name: ER_CHART_CHUNK, test: /node_modules[\\/]er-chart[\\/]/u },
          ],
        },
      },
    },
  },
})
