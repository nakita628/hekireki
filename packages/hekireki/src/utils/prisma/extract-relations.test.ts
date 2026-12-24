import { describe, expect, it, vi } from 'vite-plus/test'

import { makeRelationsOnly, relationProps } from './extract-relations.js'

/** A comment for each model with relations, and nothing for one without. */
const relationsComment: Parameters<typeof makeRelationsOnly>[2] = (model, relProps) =>
  relProps.length === 0 ? null : `// relations for ${model.name}`

describe('relationProps', () => {
  it('is the relation fields of a model, a list of the related one marked as many', () => {
    expect(
      relationProps({
        fields: [
          { name: 'id', type: 'String', kind: 'scalar', isList: false },
          { name: 'tags', type: 'String', kind: 'scalar', isList: true },
          { name: 'posts', type: 'Post', kind: 'object', isList: true },
          { name: 'profile', type: 'Profile', kind: 'object', isList: false },
        ],
      }),
    ).toStrictEqual([
      { key: 'posts', targetModel: 'Post', isMany: true },
      { key: 'profile', targetModel: 'Profile', isMany: false },
    ])
  })

  it('is none for a model without relations', () => {
    expect(
      relationProps({ fields: [{ name: 'id', type: 'Int', kind: 'scalar', isList: false }] }),
    ).toStrictEqual([])
  })

  it('names the model itself for a self-relation', () => {
    expect(
      relationProps({
        fields: [
          { name: 'manager', type: 'Employee', kind: 'object', isList: false },
          { name: 'subordinates', type: 'Employee', kind: 'object', isList: true },
        ],
      }),
    ).toStrictEqual([
      { key: 'manager', targetModel: 'Employee', isMany: false },
      { key: 'subordinates', targetModel: 'Employee', isMany: true },
    ])
  })
})

describe('makeRelationsOnly', () => {
  it('should call makeRelations for each model and join results', () => {
    const mockMakeRelations = vi.fn<Parameters<typeof makeRelationsOnly>[2]>(relationsComment)

    const dmmf = {
      datamodel: {
        models: [
          {
            name: 'User',
            fields: [
              { name: 'id', type: 'Int', kind: 'scalar', isRequired: true, isList: false },
              { name: 'posts', kind: 'object', type: 'Post', isList: true, isRequired: false },
            ],
          },
          {
            name: 'Post',
            fields: [
              { name: 'id', type: 'Int', kind: 'scalar', isRequired: true, isList: false },
              { name: 'author', kind: 'object', type: 'User', isList: false, isRequired: true },
            ],
          },
        ],
      },
    }

    const result = makeRelationsOnly(dmmf, true, mockMakeRelations)

    expect(mockMakeRelations).toHaveBeenCalledTimes(2)
    expect(result).toBe('// relations for User\n\n// relations for Post')
  })

  it('should filter out null results from makeRelations', () => {
    const mockMakeRelations = vi.fn<Parameters<typeof makeRelationsOnly>[2]>(() => null)

    const dmmf = {
      datamodel: {
        models: [
          {
            name: 'Setting',
            fields: [{ name: 'id', type: 'Int', kind: 'scalar', isRequired: true, isList: false }],
          },
        ],
      },
    }

    const result = makeRelationsOnly(dmmf, false, mockMakeRelations)
    expect(result).toBe('')
  })

  it('should pass correct relProps to makeRelations', () => {
    const capturedRelProps: unknown[] = []
    const mockMakeRelations = vi.fn<Parameters<typeof makeRelationsOnly>[2]>((_model, relProps) => {
      capturedRelProps.push(relProps)
      return null
    })

    const dmmf = {
      datamodel: {
        models: [
          {
            name: 'User',
            fields: [
              { name: 'id', type: 'Int', kind: 'scalar', isRequired: true, isList: false },
              { name: 'posts', kind: 'object', type: 'Post', isList: true, isRequired: false },
            ],
          },
        ],
      },
    }

    makeRelationsOnly(dmmf, true, mockMakeRelations)

    expect(capturedRelProps[0]).toStrictEqual([{ key: 'posts', targetModel: 'Post', isMany: true }])
  })
})
