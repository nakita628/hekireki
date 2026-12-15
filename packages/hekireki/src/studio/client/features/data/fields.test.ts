import { describe, expect, it } from 'vite-plus/test'

import { dataFields } from './fields.js'

const BASE = {
  kind: 'scalar',
  isList: false,
  isRequired: true,
  isId: false,
  isForeignKey: false,
  default: null,
  documentation: null,
} as const

describe('dataFields', () => {
  it('types each column in by its Prisma type, and leaves relation fields out', () => {
    expect(
      dataFields(
        {
          primaryKey: null,
          fields: [
            { ...BASE, name: 'id', type: 'Int', isId: true, default: 'autoincrement()' },
            { ...BASE, name: 'email', type: 'String', documentation: 'Where mail goes' },
            { ...BASE, name: 'score', type: 'Float', isRequired: false },
            { ...BASE, name: 'active', type: 'Boolean', default: 'true' },
            { ...BASE, name: 'role', type: 'Role', kind: 'enum' },
            { ...BASE, name: 'tags', type: 'Int', isList: true },
            { ...BASE, name: 'createdAt', type: 'DateTime' },
            { ...BASE, name: 'authorId', type: 'BigInt', isForeignKey: true },
            { ...BASE, name: 'author', type: 'User', kind: 'object' },
          ],
        },
        [{ name: 'Role', values: [{ name: 'ADMIN' }, { name: 'MEMBER' }] }],
      ),
    ).toStrictEqual([
      {
        name: 'id',
        input: 'integer',
        isRequired: true,
        isId: true,
        isGenerated: true,
        isForeignKey: false,
        documentation: null,
      },
      {
        name: 'email',
        input: 'text',
        isRequired: true,
        isId: false,
        isGenerated: false,
        isForeignKey: false,
        documentation: 'Where mail goes',
      },
      {
        name: 'score',
        input: 'number',
        isRequired: false,
        isId: false,
        isGenerated: false,
        isForeignKey: false,
        documentation: null,
      },
      {
        name: 'active',
        input: 'boolean',
        isRequired: true,
        isId: false,
        isGenerated: true,
        isForeignKey: false,
        documentation: null,
      },
      {
        name: 'role',
        input: 'enum',
        isRequired: true,
        isId: false,
        isGenerated: false,
        isForeignKey: false,
        documentation: null,
        options: ['ADMIN', 'MEMBER'],
      },
      {
        name: 'tags',
        input: 'text',
        isRequired: true,
        isId: false,
        isGenerated: false,
        isForeignKey: false,
        documentation: null,
      },
      {
        name: 'createdAt',
        input: 'text',
        isRequired: true,
        isId: false,
        isGenerated: false,
        isForeignKey: false,
        documentation: null,
      },
      {
        name: 'authorId',
        input: 'integer',
        isRequired: true,
        isId: false,
        isGenerated: false,
        isForeignKey: true,
        documentation: null,
      },
    ])
  })

  it('marks the columns of a block-level key, and gives an enum nobody declared no values', () => {
    expect(
      dataFields(
        {
          primaryKey: ['postId', 'tagId'],
          fields: [
            { ...BASE, name: 'postId', type: 'Int' },
            { ...BASE, name: 'tagId', type: 'Int' },
            { ...BASE, name: 'kind', type: 'Gone', kind: 'enum' },
          ],
        },
        [],
      ).map(({ name, isId, options }) => ({ name, isId, options })),
    ).toStrictEqual([
      { name: 'postId', isId: true, options: undefined },
      { name: 'tagId', isId: true, options: undefined },
      { name: 'kind', isId: false, options: [] },
    ])
  })
})
