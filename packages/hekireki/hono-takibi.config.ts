import { defineConfig } from 'hono-takibi'

export default defineConfig({
  input: 'main.tsp',
  output: 'src/studio/api/routes/index.ts',
  basePath: '/api',
  readonly: true,
  format: {
    printWidth: 100,
    singleQuote: true,
    semi: false,
  },
  // The typed `hc` client of the app (`hc<typeof api>('/').api`): the hooks and the pages import
  // it from lib. The generator keeps the line that exports it in lib/index.ts.
  client: {
    output: 'src/studio/lib/client.ts',
  },
  'tanstack-query': {
    output: 'src/studio/hooks/index.ts',
  },
  template: {
    routeHandler: true,
    split: true,
  },
  exportSchemas: true,
  docs: {
    output: 'docs/studio-api.md',
    curl: true,
    baseUrl: 'http://localhost:5555',
  },
})
