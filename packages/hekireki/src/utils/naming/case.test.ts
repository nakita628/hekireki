import { describe, expect, it } from 'vite-plus/test'

import { lowerFirst, makePascalCase, makeSnakeCase, pascalCase, upperFirst } from './case.js'

describe('makeSnakeCase', () => {
  it('converts PascalCase to snake_case', () => {
    expect(makeSnakeCase('TodoTag')).toBe('todo_tag')
    expect(makeSnakeCase('User')).toBe('user')
    expect(makeSnakeCase('Category')).toBe('category')
  })
  it('converts camelCase to snake_case', () => {
    expect(makeSnakeCase('todoTag')).toBe('todo_tag')
    expect(makeSnakeCase('userProfile')).toBe('user_profile')
  })
  it('handles single lowercase word', () => {
    expect(makeSnakeCase('tag')).toBe('tag')
  })
  it('handles empty string', () => {
    expect(makeSnakeCase('')).toBe('')
  })
  it('handles consecutive uppercase (acronyms)', () => {
    expect(makeSnakeCase('HTMLParser')).toBe('htmlparser')
    expect(makeSnakeCase('APIKey')).toBe('apikey')
  })
  it('handles single character', () => {
    expect(makeSnakeCase('A')).toBe('a')
  })
  it('handles already snake_case', () => {
    expect(makeSnakeCase('user_profile')).toBe('user_profile')
  })
})

describe('makePascalCase', () => {
  it.each([
    ['user_profile', 'UserProfile'],
    ['userProfile', 'UserProfile'],
    ['API_KEY', 'APIKEY'],
    ['snake__double', 'SnakeDouble'],
    ['1st_place', '1stPlace'],
    ['', ''],
  ])('%s → %s', (name, expected) => {
    expect(makePascalCase(name)).toBe(expected)
  })
})

describe('pascalCase', () => {
  it.each([
    ['user', 'User'],
    ['bigNum', 'BigNum'],
    ['sku_code', 'SkuCode'],
    ['order_line_item', 'OrderLineItem'],
    ['snake__double', 'SnakeDouble'],
    ['already_Pascal', 'AlreadyPascal'],
    ['userID', 'UserID'],
    ['XMLHttp', 'XMLHttp'],
    ['AnotherModelWithAName', 'AnotherModelWithAName'],
    ['ID', 'Id'],
    ['PENDING_REVIEW', 'PendingReview'],
    ['FOO_BAR', 'FooBar'],
    ['link_only', 'LinkOnly'],
    ['v2_api', 'V2Api'],
    ['a1b2', 'A1b2'],
    ['Tag_', 'Tag'],
    ['_1st', '_1st'],
  ])('names %s %s', (name, expected) => {
    expect(pascalCase(name)).toBe(expected)
  })
})

describe('upperFirst', () => {
  it.each([
    ['user', 'User'],
    ['orderItem', 'OrderItem'],
    ['User', 'User'],
    ['_private', '_private'],
    ['', ''],
  ])('%s → %s', (text, raised) => {
    expect(upperFirst(text)).toBe(raised)
  })
})

// `User` → `user`: the property Prisma Client exposes a model under, and the label of a type.
describe('lowerFirst', () => {
  it.each([
    ['User', 'user'],
    ['OrderItem', 'orderItem'],
    ['URLThing', 'uRLThing'],
    ['A', 'a'],
    ['user', 'user'],
    ['order_line_item', 'order_line_item'],
    ['_Private', '_Private'],
    ['', ''],
  ])('%s → %s', (text, lowered) => {
    expect(lowerFirst(text)).toBe(lowered)
  })
})
