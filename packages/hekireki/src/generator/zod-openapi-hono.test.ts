import type { DMMF } from '@prisma/generator-helper'
import { describe, expect, it } from 'vite-plus/test'

import { apiAccess } from '../helper/zod-openapi-hono.js'
import {
  fillHandlers,
  guardedPaths,
  guardPaths,
  handlerBodies,
  routeOperations,
  zodOpenapiHonoDocument,
} from './zod-openapi-hono.js'

/** The property names of a component schema, none where it has no properties. */
function propertyNames(schema: { readonly properties?: object | undefined } | undefined) {
  return Object.keys(schema?.properties ?? {})
}

function makeField(overrides: Partial<DMMF.Field> & { name: string; type: string }): DMMF.Field {
  return {
    kind: 'scalar',
    isList: false,
    isRequired: true,
    isUnique: false,
    isId: false,
    isReadOnly: false,
    isGenerated: false,
    isUpdatedAt: false,
    hasDefaultValue: false,
    ...overrides,
  }
}

function makeModel(overrides: Partial<DMMF.Model> & { name: string; fields: DMMF.Field[] }) {
  return {
    dbName: null,
    schema: null,
    primaryKey: null,
    uniqueFields: [],
    uniqueIndexes: [],
    isGenerated: false,
    ...overrides,
  } satisfies DMMF.Model
}

const USER = makeModel({
  name: 'User',
  dbName: 'users',
  documentation: 'A user.',
  fields: [
    makeField({
      name: 'id',
      type: 'String',
      isId: true,
      hasDefaultValue: true,
      default: { name: 'uuid', args: [] },
    }),
    makeField({ name: 'email', type: 'String', documentation: 'Login\n@z.email()' }),
    makeField({ name: 'role', type: 'Role', kind: 'enum', hasDefaultValue: true, default: 'USER' }),
    makeField({ name: 'tags', type: 'String', isList: true, isRequired: false }),
    makeField({ name: 'meta', type: 'Json', isRequired: false }),
    makeField({ name: 'createdAt', type: 'DateTime', dbName: 'created_at', isUpdatedAt: true }),
    makeField({ name: 'posts', type: 'Post', kind: 'object', isList: true, isRequired: false }),
  ],
})

const ORDER = makeModel({
  name: 'OrderItem',
  fields: [
    makeField({ name: 'orderId', type: 'BigInt' }),
    makeField({ name: 'sku', type: 'String' }),
    makeField({ name: 'price', type: 'Decimal' }),
    makeField({ name: 'image', type: 'Bytes', isRequired: false }),
  ],
  primaryKey: { name: null, fields: ['orderId', 'sku'] },
})

const LOG = makeModel({ name: 'Log', fields: [makeField({ name: 'line', type: 'String' })] })

const DATAMODEL: DMMF.Datamodel = {
  models: [USER, ORDER, LOG],
  enums: [
    {
      name: 'Role',
      values: [
        { name: 'USER', dbName: 'user' },
        { name: 'ADMIN', dbName: null },
      ],
      dbName: null,
    },
  ],
  types: [],
  indexes: [],
}

const document = zodOpenapiHonoDocument(DATAMODEL, { title: 'API', version: '1.0.0' })

describe('zodOpenapiHonoDocument', () => {
  it('writes a row as Prisma Client reads it: Prisma names, enum names, every field present', () => {
    expect(document.components.schemas['User']).toStrictEqual({
      type: 'object',
      properties: {
        id: { type: 'string' },
        email: { type: 'string', description: 'Login' },
        role: { type: 'string', enum: ['USER', 'ADMIN'] },
        tags: { type: 'array', items: { type: 'string' } },
        meta: {},
        createdAt: { type: 'string', format: 'date-time' },
      },
      required: ['id', 'email', 'role', 'tags', 'meta', 'createdAt'],
      description: 'A user.',
    })
  })

  it('requires what a create cannot do without, and nothing for an update, which leaves out the key', () => {
    expect(document.components.schemas['UserCreate']?.required).toStrictEqual(['email'])
    expect(document.components.schemas['UserUpdate']).toStrictEqual({
      type: 'object',
      properties: {
        email: { type: 'string', description: 'Login' },
        role: { type: 'string', enum: ['USER', 'ADMIN'] },
        tags: { type: 'array', items: { type: 'string' } },
        meta: {},
      },
    })
  })

  it('takes no field the server fills: a generated @default or @updatedAt', () => {
    // id is @default(uuid()), createdAt is @updatedAt; role's @default("USER") is a plain value.
    expect(propertyNames(document.components.schemas['UserCreate'])).toStrictEqual([
      'email',
      'role',
      'tags',
      'meta',
    ])
  })

  it('pages a list by limit and offset, at most 100, and says the total in a header', () => {
    expect(document.paths['/users']?.['get']).toStrictEqual({
      tags: ['User'],
      summary: 'List users',
      operationId: 'listUsers',
      parameters: [
        {
          name: 'limit',
          in: 'query',
          required: false,
          description: 'How many users to answer, at most 100.',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        },
        {
          name: 'offset',
          in: 'query',
          required: false,
          description: 'How many users to skip, in the order of the key.',
          schema: { type: 'integer', minimum: 0, default: 0 },
        },
      ],
      responses: {
        '200': {
          description: 'The users, at most `limit` of them after `offset`.',
          headers: {
            'X-Total-Count': {
              description: 'How many users there are in all.',
              schema: { type: 'integer', minimum: 0 },
            },
          },
          content: {
            'application/json': {
              schema: { type: 'array', items: { $ref: '#/components/schemas/User' } },
            },
          },
        },
      },
    })
  })

  it('types a bigint as an integer, a decimal as a string, bytes as base64', () => {
    expect(document.components.schemas['OrderItem']?.properties).toStrictEqual({
      orderId: { type: 'integer' },
      sku: { type: 'string' },
      price: { type: 'string' },
      image: { type: ['string', 'null'], format: 'byte' },
    })
  })

  it('addresses a row by every field of a composite key, and gives a model without one no item path', () => {
    expect(Object.keys(document.paths)).toStrictEqual([
      '/users',
      '/users/{id}',
      '/order-items',
      '/order-items/{orderId}/{sku}',
      '/logs',
    ])
  })
})

describe('zodOpenapiHonoDocument with auth', () => {
  const guarded = zodOpenapiHonoDocument(DATAMODEL, { title: 'API', version: '1.0.0', auth: 'jwt' })

  it('asks every operation for a bearer JWT and says it answers 401 without one', () => {
    expect(guarded.components.securitySchemes).toStrictEqual({
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    })
    expect(guarded.paths['/users/{id}']).toStrictEqual({
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: {
        tags: ['User'],
        summary: 'Get an user',
        operationId: 'getUser',
        responses: {
          '200': {
            description: 'The user.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
          },
          '401': { description: 'No valid bearer token.' },
          '403': { description: 'The token holds none of the roles the API asks for.' },
          '404': { description: 'No user has this key.' },
        },
        security: [{ bearerAuth: [] }],
      },
      patch: {
        tags: ['User'],
        summary: 'Update an user',
        operationId: 'updateUser',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/UserUpdate' } },
          },
        },
        responses: {
          '200': {
            description: 'The user changed.',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
          },
          '401': { description: 'No valid bearer token.' },
          '403': { description: 'The token holds none of the roles the API asks for.' },
          '404': { description: 'No user has this key.' },
        },
        security: [{ bearerAuth: [] }],
      },
      delete: {
        tags: ['User'],
        summary: 'Delete an user',
        operationId: 'deleteUser',
        responses: {
          '204': { description: 'The user is deleted.' },
          '401': { description: 'No valid bearer token.' },
          '403': { description: 'The token holds none of the roles the API asks for.' },
          '404': { description: 'No user has this key.' },
        },
        security: [{ bearerAuth: [] }],
      },
    })
  })

  it('names the header Cloudflare Access puts its token in, for auth = "cloudflare-access"', () => {
    const access = zodOpenapiHonoDocument(DATAMODEL, {
      title: 'API',
      version: '1.0.0',
      auth: 'cloudflare-access',
    })
    expect(access.components.securitySchemes).toStrictEqual({
      cloudflareAccess: { type: 'apiKey', in: 'header', name: 'Cf-Access-Jwt-Assertion' },
    })
    expect(access.paths['/users/{id}']?.['get']).toStrictEqual({
      tags: ['User'],
      summary: 'Get an user',
      operationId: 'getUser',
      responses: {
        '200': {
          description: 'The user.',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
        },
        '401': { description: 'No valid Cloudflare Access token.' },
        '403': { description: 'The token holds none of the roles the API asks for.' },
        '404': { description: 'No user has this key.' },
      },
      security: [{ cloudflareAccess: [] }],
    })
  })

  it('guards every model under its resource', () => {
    expect(guardedPaths(DATAMODEL)).toStrictEqual(['/users/*', '/order-items/*', '/logs/*'])
  })
})

describe('handlerBodies', () => {
  const bodies = handlerBodies(DATAMODEL)

  it('lists a page in the order of the key, with the total beside it', () => {
    expect(bodies.get('listUsers')).toBe(
      [
        "const { limit, offset } = c.req.valid('query')",
        'const [rows, total] = await Promise.all([',
        "prisma.user.findMany({ take: limit, skip: offset, orderBy: [{ id: 'asc' }] }),",
        'prisma.user.count(),',
        '])',
        "return c.json(rows, 200, { 'X-Total-Count': String(total) })",
      ].join('\n'),
    )
    expect(bodies.get('listOrderItems')).toBe(
      [
        "const { limit, offset } = c.req.valid('query')",
        'const [rows, total] = await Promise.all([',
        "prisma.orderItem.findMany({ take: limit, skip: offset, orderBy: [{ orderId: 'asc' }, { sku: 'asc' }] }),",
        'prisma.orderItem.count(),',
        '])',
        "return c.json(rows.map((row) => ({ ...row, orderId: Number(row.orderId), image: row.image === null ? null : Buffer.from(row.image).toString('base64') })), 200, { 'X-Total-Count': String(total) })",
      ].join('\n'),
    )
    expect(bodies.get('listLogs')).toBe(
      [
        "const { limit, offset } = c.req.valid('query')",
        'const [rows, total] = await Promise.all([',
        'prisma.log.findMany({ take: limit, skip: offset }),',
        'prisma.log.count(),',
        '])',
        "return c.json(rows, 200, { 'X-Total-Count': String(total) })",
      ].join('\n'),
    )
  })

  it('finds a row by its key, answering 404 where none has it', () => {
    expect(bodies.get('getUser')).toBe(
      [
        "const data = c.req.valid('param')",
        'const row = await prisma.user.findFirst({ where: { id: data.id } })',
        'if (row === null) return c.body(null, 404)',
        'return c.json(row, 200)',
      ].join('\n'),
    )
    expect(bodies.get('deleteOrderItem')).toBe(
      [
        "const data = c.req.valid('param')",
        'const { count } = await prisma.orderItem.deleteMany({ where: { orderId: data.orderId, sku: data.sku } })',
        'if (count === 0) return c.body(null, 404)',
        'return c.body(null, 204)',
      ].join('\n'),
    )
  })

  it('answers a bigint as a number and bytes as base64, and decodes the bytes it is sent', () => {
    expect(bodies.get('listOrderItems')).toBe(
      [
        "const { limit, offset } = c.req.valid('query')",
        'const [rows, total] = await Promise.all([',
        "prisma.orderItem.findMany({ take: limit, skip: offset, orderBy: [{ orderId: 'asc' }, { sku: 'asc' }] }),",
        'prisma.orderItem.count(),',
        '])',
        "return c.json(rows.map((row) => ({ ...row, orderId: Number(row.orderId), image: row.image === null ? null : Buffer.from(row.image).toString('base64') })), 200, { 'X-Total-Count': String(total) })",
      ].join('\n'),
    )
    expect(bodies.get('createOrderItem')).toBe(
      [
        "const data = c.req.valid('json')",
        "const row = await prisma.orderItem.create({ data: { ...data, image: data.image === undefined ? undefined : data.image === null ? null : new Uint8Array(Buffer.from(data.image, 'base64')) } })",
        "return c.json({ ...row, orderId: Number(row.orderId), image: row.image === null ? null : Buffer.from(row.image).toString('base64') }, 201)",
      ].join('\n'),
    )
  })

  it('reads the body as data and hands it to Prisma as it is', () => {
    expect(bodies.get('createUser')).toBe(
      [
        "const data = c.req.valid('json')",
        'const row = await prisma.user.create({ data })',
        'return c.json(row, 201)',
      ].join('\n'),
    )
    expect(bodies.get('updateUser')).toBe(
      [
        "const data = { ...c.req.valid('param'), ...c.req.valid('json') }",
        'const { count } = await prisma.user.updateMany({ where: { id: data.id }, data })',
        'if (count === 0) return c.body(null, 404)',
        'const row = await prisma.user.findFirstOrThrow({ where: { id: data.id } })',
        'return c.json(row, 200)',
      ].join('\n'),
    )
  })

  it('reads a key field named as a variable of the handler from data like any other', () => {
    const blob = makeModel({
      name: 'Blob',
      fields: [
        makeField({ name: 'data', type: 'String', isId: true }),
        makeField({ name: 'size', type: 'Int' }),
      ],
    })
    const update = new Map(handlerBodies({ ...DATAMODEL, models: [blob] })).get('updateBlob')
    expect(update).toBe(
      [
        "const data = { ...c.req.valid('param'), ...c.req.valid('json') }",
        'const { count } = await prisma.blob.updateMany({ where: { data: data.data }, data })',
        'if (count === 0) return c.body(null, 404)',
        'const row = await prisma.blob.findFirstOrThrow({ where: { data: data.data } })',
        'return c.json(row, 200)',
      ].join('\n'),
    )
  })

  it('has only the list and the create for a model without a key', () => {
    expect([...bodies.keys()].filter((id) => /Logs?$/u.test(id))).toStrictEqual([
      'listLogs',
      'createLog',
    ])
  })
})

const ROUTES = `import { createRoute, z } from '@hono/zod-openapi'

export const getUsersRoute = createRoute({
  method: 'get',
  path: '/users',
  operationId: 'listUsers',
})

export const getUsersIdRoute = createRoute({
  method: 'get',
  path: '/users/{id}',
  operationId: 'getUser',
})

export const getFollowsFollowerIdFollowingIdRoute = createRoute({
  method: 'get',
  path: '/follows/{followerId}/{followingId}',
  operationId: 'getFollow',
})
`

const HANDLERS = `import type { RouteHandler } from '@hono/zod-openapi'
import type { getUsersRoute, getUsersIdRoute, getFollowsFollowerIdFollowingIdRoute } from '../routes'

export const getUsersRouteHandler: RouteHandler<typeof getUsersRoute> = async (c) => {}

export const getUsersIdRouteHandler: RouteHandler<typeof getUsersIdRoute> = async (c) => {
  return c.json(await custom(), 200)
}

export const getFollowsFollowerIdFollowingIdRouteHandler: RouteHandler<
  typeof getFollowsFollowerIdFollowingIdRoute
> = async (
  c,
) => {}
`

describe('routeOperations', () => {
  it('reads the operation id of each route by its name', () => {
    expect([...routeOperations(ROUTES)]).toStrictEqual([
      ['getUsersRoute', 'listUsers'],
      ['getUsersIdRoute', 'getUser'],
      ['getFollowsFollowerIdFollowingIdRoute', 'getFollow'],
    ])
  })
})

describe('fillHandlers', () => {
  const operations = routeOperations(ROUTES)
  const bodies = new Map([
    ['listUsers', 'const rows = await prisma.user.findMany()\nreturn c.json(rows, 200)'],
    ['getUser', 'return c.body(null, 404)'],
    ['getFollow', 'return c.body(null, 404)'],
  ])

  it('fills an empty handler, keeps one that has a body, and imports prisma after the imports', () => {
    const filled = fillHandlers(HANDLERS, operations, bodies, '../prisma')
    expect(filled).toBe(`import type { RouteHandler } from '@hono/zod-openapi'
import type { getUsersRoute, getUsersIdRoute, getFollowsFollowerIdFollowingIdRoute } from '../routes'
import { prisma } from '../prisma'

export const getUsersRouteHandler: RouteHandler<typeof getUsersRoute> = async (c) => {
const rows = await prisma.user.findMany()
return c.json(rows, 200)
}

export const getUsersIdRouteHandler: RouteHandler<typeof getUsersIdRoute> = async (c) => {
  return c.json(await custom(), 200)
}

export const getFollowsFollowerIdFollowingIdRouteHandler: RouteHandler<
  typeof getFollowsFollowerIdFollowingIdRoute
> = async (c) => {
return c.body(null, 404)
}
`)
  })

  it('keeps a handler with only a comment between its braces, and a file that does not parse', () => {
    const commented = HANDLERS.replace(
      'RouteHandler<typeof getUsersRoute> = async (c) => {}',
      'RouteHandler<typeof getUsersRoute> = async (c) => {\n  // later\n}',
    )
    expect(fillHandlers(commented, operations, bodies, '../prisma'))
      .toBe(`import type { RouteHandler } from '@hono/zod-openapi'
import type { getUsersRoute, getUsersIdRoute, getFollowsFollowerIdFollowingIdRoute } from '../routes'
import { prisma } from '../prisma'

export const getUsersRouteHandler: RouteHandler<typeof getUsersRoute> = async (c) => {
  // later
}

export const getUsersIdRouteHandler: RouteHandler<typeof getUsersIdRoute> = async (c) => {
  return c.json(await custom(), 200)
}

export const getFollowsFollowerIdFollowingIdRouteHandler: RouteHandler<
  typeof getFollowsFollowerIdFollowingIdRoute
> = async (c) => {
return c.body(null, 404)
}
`)
    const broken = `${HANDLERS}\nexport const = `
    expect(fillHandlers(broken, operations, bodies, '../prisma')).toBe(broken)
  })

  it('changes nothing when every handler has a body', () => {
    const filled = fillHandlers(HANDLERS, operations, bodies, '../prisma')
    expect(fillHandlers(filled, operations, bodies, '../prisma')).toBe(filled)
  })
})

const APP = `import { OpenAPIHono } from '@hono/zod-openapi'
import { getUsersRoute } from './routes'

const app = new OpenAPIHono()

export const api = app.openapi(getUsersRoute, getUsersRouteHandler)

export default app
`

describe('guardPaths', () => {
  it('imports auth and runs it on every path after the app is made', () => {
    expect(guardPaths(APP, ['/users/*', '/posts/*'])).toBe(
      [
        "import { OpenAPIHono } from '@hono/zod-openapi'",
        "import { getUsersRoute } from './routes'",
        "import { auth } from './auth'",
        '',
        'const app = new OpenAPIHono()',
        '',
        "app.use('/users/*', auth)",
        "app.use('/posts/*', auth)",
        '',
        'export const api = app.openapi(getUsersRoute, getUsersRouteHandler)',
        '',
        'export default app',
        '',
      ].join('\n'),
    )
  })

  it('adds only the paths not yet guarded, after the last guard, and leaves a guarded app as it is', () => {
    const once = guardPaths(APP, ['/users/*'])
    expect(guardPaths(once, ['/users/*'])).toBe(once)
    const twice = guardPaths(once, ['/users/*', '/posts/*'])
    expect(twice).toBe(
      [
        "import { OpenAPIHono } from '@hono/zod-openapi'",
        "import { getUsersRoute } from './routes'",
        "import { auth } from './auth'",
        '',
        'const app = new OpenAPIHono()',
        '',
        "app.use('/users/*', auth)",
        "app.use('/posts/*', auth)",
        '',
        'export const api = app.openapi(getUsersRoute, getUsersRouteHandler)',
        '',
        'export default app',
        '',
      ].join('\n'),
    )
  })

  it('leaves a file without an OpenAPIHono app as it is', () => {
    const code = 'export const x = 1\n'
    expect(guardPaths(code, ['/users/*'])).toBe(code)
  })
})

describe('@api.hidden and @api.readonly', () => {
  const ACCOUNT = makeModel({
    name: 'Account',
    fields: [
      makeField({
        name: 'id',
        type: 'Int',
        isId: true,
        hasDefaultValue: true,
        default: { name: 'autoincrement', args: [] },
      }),
      makeField({ name: 'email', type: 'String' }),
      makeField({
        name: 'role',
        type: 'String',
        hasDefaultValue: true,
        default: 'user',
        documentation: '@api.readonly',
      }),
      makeField({
        name: 'passwordHash',
        type: 'String',
        documentation: 'The bcrypt hash.\n@api.hidden',
      }),
      makeField({ name: 'secret', type: 'Bytes', isRequired: false, documentation: '@api.hidden' }),
    ],
  })
  const datamodel = { ...DATAMODEL, models: [ACCOUNT] }
  const doc = zodOpenapiHonoDocument(datamodel, { title: 'API', version: '1.0.0' })
  const bodies = handlerBodies(datamodel)

  it('reads what a field comment keeps from the API', () => {
    expect(apiAccess('The bcrypt hash.\n@api.hidden')).toBe('hidden')
    expect(apiAccess('  @api.readonly  ')).toBe('readonly')
    expect(apiAccess('Mentions @api.hidden in prose')).toBeUndefined()
    expect(apiAccess(undefined)).toBeUndefined()
  })

  it('answers neither hidden field, and the readonly one', () => {
    expect(propertyNames(doc.components.schemas['Account'])).toStrictEqual(['id', 'email', 'role'])
  })

  it('takes neither the hidden nor the readonly fields, on a create or an update', () => {
    expect(propertyNames(doc.components.schemas['AccountCreate'])).toStrictEqual(['email'])
    expect(propertyNames(doc.components.schemas['AccountUpdate'])).toStrictEqual(['email'])
  })

  it('omits the hidden fields from every row Prisma answers, and never encodes one', () => {
    expect(bodies.get('listAccounts')).toBe(
      [
        "const { limit, offset } = c.req.valid('query')",
        'const [rows, total] = await Promise.all([',
        "prisma.account.findMany({ take: limit, skip: offset, orderBy: [{ id: 'asc' }], omit: { passwordHash: true, secret: true } }),",
        'prisma.account.count(),',
        '])',
        "return c.json(rows, 200, { 'X-Total-Count': String(total) })",
      ].join('\n'),
    )
    expect(bodies.get('createAccount')).toBe(
      [
        "const data = c.req.valid('json')",
        'const row = await prisma.account.create({ data, omit: { passwordHash: true, secret: true } })',
        'return c.json(row, 201)',
      ].join('\n'),
    )
    expect(bodies.get('getAccount')).toBe(
      [
        "const data = c.req.valid('param')",
        'const row = await prisma.account.findFirst({ where: { id: data.id }, omit: { passwordHash: true, secret: true } })',
        'if (row === null) return c.body(null, 404)',
        'return c.json(row, 200)',
      ].join('\n'),
    )
    expect(bodies.get('updateAccount')).toBe(
      [
        "const data = { ...c.req.valid('param'), ...c.req.valid('json') }",
        'const { count } = await prisma.account.updateMany({ where: { id: data.id }, data })',
        'if (count === 0) return c.body(null, 404)',
        'const row = await prisma.account.findFirstOrThrow({ where: { id: data.id }, omit: { passwordHash: true, secret: true } })',
        'return c.json(row, 200)',
      ].join('\n'),
    )
  })
})
