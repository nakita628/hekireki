import { describe, expect, it } from 'vite-plus/test'

import {
  makeTypeBoxEnumExpression,
  makeTypeBoxInfer,
  makeTypeBoxProperties,
  makeTypeBoxRelations,
  makeTypeBoxSchema,
  makeTypeBoxSchemas,
  PRISMA_TO_TYPEBOX,
  typeboxSchemaCode,
} from './typebox.js'

describe('helper/typebox', () => {
  describe('PRISMA_TO_TYPEBOX', () => {
    it('maps Prisma types to TypeBox types', () => {
      expect(PRISMA_TO_TYPEBOX['String']).toBe('Type.String()')
      expect(PRISMA_TO_TYPEBOX['Int']).toBe('Type.Integer()')
      expect(PRISMA_TO_TYPEBOX['Float']).toBe('Type.Number()')
      expect(PRISMA_TO_TYPEBOX['Boolean']).toBe('Type.Boolean()')
      expect(PRISMA_TO_TYPEBOX['DateTime']).toBe('Type.Date()')
      expect(PRISMA_TO_TYPEBOX['BigInt']).toBe('Type.BigInt()')
      expect(PRISMA_TO_TYPEBOX['Decimal']).toBe('Type.Number()')
      expect(PRISMA_TO_TYPEBOX['Json']).toBe('Type.Unknown()')
      expect(PRISMA_TO_TYPEBOX['Bytes']).toBe('Type.Any()')
    })
  })

  describe('makeTypeBoxSchemas', () => {
    it.concurrent('schemas', () => {
      const result = makeTypeBoxSchemas([
        {
          documentation: '',
          modelName: 'User',
          fieldName: 'id',
          validation: 'Type.String()',
          isRequired: true,
        },
        {
          documentation: '',
          modelName: 'User',
          fieldName: 'name',
          validation: 'Type.String()',
          isRequired: true,
        },
      ])
      const expected = `export const UserSchema = Type.Object({
  id: Type.String(),
  name: Type.String(),
})`
      expect(result).toBe(expected)
    })

    it.concurrent('wraps optional fields with Type.Optional', () => {
      const result = makeTypeBoxSchemas([
        {
          documentation: '',
          modelName: 'User',
          fieldName: 'id',
          validation: 'Type.String()',
          isRequired: true,
        },
        {
          documentation: '',
          modelName: 'User',
          fieldName: 'email',
          validation: 'Type.String()',
          isRequired: false,
        },
      ])
      const expected = `export const UserSchema = Type.Object({
  id: Type.String(),
  email: Type.Optional(Type.String()),
})`
      expect(result).toBe(expected)
    })
  })

  describe('makeTypeBoxRelations', () => {
    it('returns null when no relations', () => {
      const result = makeTypeBoxRelations({ name: 'User' }, [])
      expect(result).toBeNull()
    })

    it('generates relation schema with spread and relation fields', () => {
      const relProps = [
        { key: 'posts', targetModel: 'Post', isMany: true },
        { key: 'profile', targetModel: 'Profile', isMany: false },
      ]

      const result = makeTypeBoxRelations({ name: 'User' }, relProps)

      expect(result).toBe(
        'export const UserRelationsSchema = Type.Object({\n  ...UserSchema.properties,\n  posts: Type.Array(PostSchema),\n  profile: ProfileSchema,\n})',
      )
    })

    it('includes type export when includeType is true', () => {
      const relProps = [{ key: 'posts', targetModel: 'Post', isMany: true }]

      const result = makeTypeBoxRelations({ name: 'User' }, relProps, { includeType: true })

      expect(result).toBe(
        'export const UserRelationsSchema = Type.Object({\n  ...UserSchema.properties,\n  posts: Type.Array(PostSchema),\n})\n\nexport type UserRelations = Static<typeof UserRelationsSchema>',
      )
    })
  })

  describe('typebox', () => {
    it('generates full output with import and schemas', () => {
      const model = {
        name: 'User',
        fields: [
          {
            name: 'id',
            type: 'String',
            kind: 'scalar',
            isRequired: true,
            isList: false,
            documentation: '@t.Type.String()',
          },
          {
            name: 'name',
            type: 'String',
            kind: 'scalar',
            isRequired: true,
            isList: false,
            documentation: '@t.Type.String()',
          },
        ],
      }

      const result = typeboxSchemaCode([model], false)

      expect(result).toBe(
        "import { Type } from '@sinclair/typebox'\n\nexport const UserSchema = Type.Object({\n  id: Type.String(),\n  name: Type.String(),\n})",
      )
    })

    it('falls back to type mapping when no annotation', () => {
      const model = {
        name: 'Item',
        fields: [
          { name: 'id', type: 'Int', kind: 'scalar', isRequired: true, isList: false },
          { name: 'name', type: 'String', kind: 'scalar', isRequired: true, isList: false },
        ],
      }

      const result = typeboxSchemaCode([model], false)

      expect(result).toBe(
        "import { Type } from '@sinclair/typebox'\n\nexport const ItemSchema = Type.Object({\n  id: Type.Integer(),\n  name: Type.String(),\n})",
      )
    })

    it('generates type inference when type is true', () => {
      const model = {
        name: 'User',
        fields: [{ name: 'id', type: 'String', kind: 'scalar', isRequired: true, isList: false }],
      }

      const result = typeboxSchemaCode([model], true)

      expect(result).toBe(
        "import { type Static, Type } from '@sinclair/typebox'\n\nexport const UserSchema = Type.Object({\n  id: Type.String(),\n})\n\nexport type User = Static<typeof UserSchema>",
      )
    })
  })

  describe('makeTypeBoxInfer', () => {
    it('generates TypeBox Static infer type', () => {
      expect(makeTypeBoxInfer('User')).toBe('export type User = Static<typeof UserSchema>')
    })
  })

  describe('makeTypeBoxSchema', () => {
    it('generates schema with fields', () => {
      const result = makeTypeBoxSchema('Post', '  id: Type.String(),\n  title: Type.String()')
      expect(result).toBe(
        'export const PostSchema = Type.Object({\n  id: Type.String(),\n  title: Type.String()\n})',
      )
    })
  })

  describe('makeTypeBoxProperties', () => {
    const fields = [
      {
        documentation: '',
        modelName: 'User',
        fieldName: 'id',
        validation: 'Type.String()',
        isRequired: true,
      },
    ] as const
    it('generates properties', () => {
      expect(makeTypeBoxProperties(fields)).toBe('  id: Type.String(),')
    })
    it('wraps optional fields with Type.Optional', () => {
      const optionalFields = [{ ...fields[0], isRequired: false }]
      expect(makeTypeBoxProperties(optionalFields)).toBe('  id: Type.Optional(Type.String()),')
    })
    it('uses Type.Unknown() for null validation', () => {
      const nullFields = [{ ...fields[0], validation: null }]
      expect(makeTypeBoxProperties(nullFields)).toBe('  id: Type.Unknown(),')
    })
  })

  describe('makeTypeBoxEnumExpression', () => {
    it('generates Type.Union with Type.Literal', () => {
      expect(makeTypeBoxEnumExpression(['USER', 'ADMIN'])).toBe(
        "Type.Union([Type.Literal('USER'), Type.Literal('ADMIN')])",
      )
    })
    it('handles single value', () => {
      expect(makeTypeBoxEnumExpression(['ACTIVE'])).toBe("Type.Union([Type.Literal('ACTIVE')])")
    })
  })

  describe('E-Commerce order pattern', () => {
    it('generates Order schema with enum and type', () => {
      const models = [
        {
          name: 'Order',
          fields: [
            {
              name: 'id',
              type: 'String',
              kind: 'scalar',
              isRequired: true,
              isList: false,
              documentation: "@t.Type.String({ format: 'uuid' })",
            },
            {
              name: 'status',
              type: 'OrderStatus',
              kind: 'enum',
              isRequired: true,
              isList: false,
            },
            {
              name: 'totalAmount',
              type: 'Int',
              kind: 'scalar',
              isRequired: true,
              isList: false,
            },
          ],
        },
      ]
      const enums = [
        {
          name: 'OrderStatus',
          values: [
            { name: 'PENDING' },
            { name: 'CONFIRMED' },
            { name: 'SHIPPED' },
            { name: 'DELIVERED' },
            { name: 'CANCELLED' },
          ],
        },
      ]
      const result = typeboxSchemaCode(models, true, enums)
      expect(result).toBe(
        "import { type Static, Type } from '@sinclair/typebox'\n\nexport const OrderSchema = Type.Object({\n  id: Type.String({ format: 'uuid' }),\n  status: Type.Union([Type.Literal('PENDING'), Type.Literal('CONFIRMED'), Type.Literal('SHIPPED'), Type.Literal('DELIVERED'), Type.Literal('CANCELLED')]),\n  totalAmount: Type.Integer(),\n})\n\nexport type Order = Static<typeof OrderSchema>",
      )
    })

    it('generates Order schema with optional note field', () => {
      const result = makeTypeBoxSchemas([
        {
          documentation: '',
          modelName: 'Order',
          fieldName: 'id',
          validation: "Type.String({ format: 'uuid' })",
          isRequired: true,
        },
        {
          documentation: '',
          modelName: 'Order',
          fieldName: 'note',
          validation: 'Type.String()',
          isRequired: false,
        },
      ])
      expect(result).toBe(`export const OrderSchema = Type.Object({
  id: Type.String({ format: 'uuid' }),
  note: Type.Optional(Type.String()),
})`)
    })

    it('generates Order relations', () => {
      const result = makeTypeBoxRelations(
        { name: 'Order' },
        [
          { key: 'items', targetModel: 'OrderItem', isMany: true },
          { key: 'customer', targetModel: 'Customer', isMany: false },
        ],
        { includeType: true },
      )
      expect(result).toBe(
        'export const OrderRelationsSchema = Type.Object({\n  ...OrderSchema.properties,\n  items: Type.Array(OrderItemSchema),\n  customer: CustomerSchema,\n})\n\nexport type OrderRelations = Static<typeof OrderRelationsSchema>',
      )
    })
  })

  describe('multiple Prisma scalar types', () => {
    it('maps all scalar types correctly', () => {
      expect(PRISMA_TO_TYPEBOX['String']).toBe('Type.String()')
      expect(PRISMA_TO_TYPEBOX['Int']).toBe('Type.Integer()')
      expect(PRISMA_TO_TYPEBOX['Float']).toBe('Type.Number()')
      expect(PRISMA_TO_TYPEBOX['Boolean']).toBe('Type.Boolean()')
      expect(PRISMA_TO_TYPEBOX['DateTime']).toBe('Type.Date()')
      expect(PRISMA_TO_TYPEBOX['BigInt']).toBe('Type.BigInt()')
      expect(PRISMA_TO_TYPEBOX['Decimal']).toBe('Type.Number()')
      expect(PRISMA_TO_TYPEBOX['Json']).toBe('Type.Unknown()')
      expect(PRISMA_TO_TYPEBOX['Bytes']).toBe('Type.Any()')
    })
  })

  describe('edge cases', () => {
    it('generates schema with all optional fields', () => {
      const result = makeTypeBoxSchemas([
        {
          documentation: '',
          modelName: 'Session',
          fieldName: 'token',
          validation: 'Type.String()',
          isRequired: false,
        },
        {
          documentation: '',
          modelName: 'Session',
          fieldName: 'expiresAt',
          validation: 'Type.Date()',
          isRequired: false,
        },
      ])
      expect(result).toBe(`export const SessionSchema = Type.Object({
  token: Type.Optional(Type.String()),
  expiresAt: Type.Optional(Type.Date()),
})`)
    })

    it('handles multiple models in a single typebox() call', () => {
      const models = [
        {
          name: 'User',
          fields: [{ name: 'id', type: 'String', kind: 'scalar', isRequired: true, isList: false }],
        },
        {
          name: 'Post',
          fields: [
            { name: 'id', type: 'String', kind: 'scalar', isRequired: true, isList: false },
            { name: 'title', type: 'String', kind: 'scalar', isRequired: true, isList: false },
          ],
        },
      ]
      const result = typeboxSchemaCode(models, false)
      expect(result).toBe(`import { Type } from '@sinclair/typebox'

export const UserSchema = Type.Object({
  id: Type.String(),
})

export const PostSchema = Type.Object({
  id: Type.String(),
  title: Type.String(),
})`)
    })

    it('relation returns null for empty relations', () => {
      expect(makeTypeBoxRelations({ name: 'Orphan' }, [])).toBeNull()
    })

    it('relation without includeType omits type export', () => {
      const result = makeTypeBoxRelations({ name: 'User' }, [
        { key: 'posts', targetModel: 'Post', isMany: true },
      ])
      expect(result).toBe(`export const UserRelationsSchema = Type.Object({
  ...UserSchema.properties,
  posts: Type.Array(PostSchema),
})`)
    })
  })

  describe('Session auth pattern', () => {
    it('generates Session schema with mixed required/optional and Date', () => {
      const models = [
        {
          name: 'Session',
          fields: [
            { name: 'id', type: 'String', kind: 'scalar', isRequired: true, isList: false },
            { name: 'userId', type: 'String', kind: 'scalar', isRequired: true, isList: false },
            { name: 'token', type: 'String', kind: 'scalar', isRequired: true, isList: false },
            {
              name: 'expiresAt',
              type: 'DateTime',
              kind: 'scalar',
              isRequired: true,
              isList: false,
            },
            { name: 'ipAddress', type: 'String', kind: 'scalar', isRequired: false, isList: false },
          ],
        },
      ]
      const result = typeboxSchemaCode(models, true)
      expect(result).toBe(`import { type Static, Type } from '@sinclair/typebox'

export const SessionSchema = Type.Object({
  id: Type.String(),
  userId: Type.String(),
  token: Type.String(),
  expiresAt: Type.Date(),
  ipAddress: Type.Optional(Type.String()),
})

export type Session = Static<typeof SessionSchema>`)
    })
  })

  describe('makeTypeBoxSchema strict/loose', () => {
    it('generates Type.Strict(Type.Object({})) for strict', () => {
      expect(makeTypeBoxSchema('User', '  id: Type.String()', 'strict')).toBe(
        `export const UserSchema = Type.Strict(Type.Object({\n  id: Type.String()\n}))`,
      )
    })

    it('generates Type.Object({}) for default', () => {
      expect(makeTypeBoxSchema('User', '  id: Type.String()')).toBe(
        `export const UserSchema = Type.Object({\n  id: Type.String()\n})`,
      )
    })

    it('generates Type.Object({}) for loose (no change)', () => {
      expect(makeTypeBoxSchema('User', '  id: Type.String()', 'loose')).toBe(
        `export const UserSchema = Type.Object({\n  id: Type.String()\n})`,
      )
    })
  })
})

describe('typeboxSchemaCode doc comments', () => {
  it('writes the prose of /// comments as JSDoc above the schema and its properties', () => {
    const model = {
      name: 'User',
      documentation: 'Application user.',
      fields: [
        {
          name: 'id',
          type: 'String',
          kind: 'scalar',
          isRequired: true,
          isList: false,
          documentation: 'Primary key',
        },
        { name: 'name', type: 'String', kind: 'scalar', isRequired: true, isList: false },
      ],
    }
    expect(typeboxSchemaCode([model], false)).toBe(`import { Type } from '@sinclair/typebox'

/** Application user. */
export const UserSchema = Type.Object({
  /** Primary key */
  id: Type.String(),
  name: Type.String(),
})`)
  })

  describe('list fields', () => {
    const listEnums = [{ name: 'Role', values: [{ name: 'USER' }, { name: 'ADMIN' }] }]
    const listModels = [
      {
        name: 'Post',
        fields: [
          { name: 'id', type: 'Int', kind: 'scalar', isRequired: true, isList: false },
          { name: 'tags', type: 'String', kind: 'scalar', isRequired: true, isList: true },
          { name: 'roles', type: 'Role', kind: 'enum', isRequired: true, isList: true },
          {
            name: 'scores',
            type: 'Int',
            kind: 'scalar',
            isRequired: true,
            isList: true,
            documentation: '@t.Type.Array(Type.Integer())',
          },
        ],
      },
    ]

    it('wraps a scalar or enum list in an array, and leaves an annotation as written', () => {
      expect(typeboxSchemaCode(listModels, false, listEnums)).toBe(
        "import { Type } from '@sinclair/typebox'\n\nexport const PostSchema = Type.Object({\n  id: Type.Integer(),\n  tags: Type.Array(Type.String()),\n  roles: Type.Array(Type.Union([Type.Literal('USER'), Type.Literal('ADMIN')])),\n  scores: Type.Array(Type.Integer()),\n})",
      )
    })
  })
})
