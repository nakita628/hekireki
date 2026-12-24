import { describe, expect, it } from 'vite-plus/test'

import { describeValue, errorMessage, issueLine, issueList } from './index.js'

describe('errorMessage', () => {
  it.each([
    [new TypeError('not a function'), 'not a function'],
    ['a thrown text', 'a thrown text'],
    [404, '404'],
    [null, 'null'],
  ])('%s → %s', (error, expected) => {
    expect(errorMessage(error)).toBe(expected)
  })
})

describe('describeValue', () => {
  it.each([
    [undefined, 'nothing'],
    [null, 'null'],
    [12n, '12n'],
    [new Date('2024-01-02T03:04:05.678Z'), '2024-01-02T03:04:05.678Z'],
    [new Uint8Array([1, 2, 3]), '<3 bytes>'],
    ['say "hi"', String.raw`"say \"hi\""`],
    [[1, 'a', true], '[1,"a",true]'],
    [{ id: 1 }, '{"id":1}'],
  ])('%s → %s', (value, expected) => {
    expect(describeValue(value)).toBe(expected)
  })
})

describe('issueLine', () => {
  it('says where in the value, and what is wrong there', () => {
    expect(issueLine({ path: ['decisions', 0, 'kind'], message: 'Invalid input' })).toBe(
      'decisions.0.kind: Invalid input',
    )
  })

  it('names the value itself for an issue without a path', () => {
    expect(issueLine({ path: [], message: 'Expected an object' })).toBe(
      '(root): Expected an object',
    )
    expect(issueLine({ message: 'Expected an object' })).toBe('(root): Expected an object')
  })
})

describe('issueList', () => {
  it('puts every issue on one line', () => {
    expect(
      issueList([
        { path: ['id'], message: 'Required' },
        { path: ['email'], message: 'Invalid email' },
      ]),
    ).toBe('id: Required; email: Invalid email')
    expect(issueList([])).toBe('')
  })
})
