import { describe, expect, it } from 'vite-plus/test'

import { floatLiteral, positiveInteger, zeroPadded } from './number.js'

describe('floatLiteral', () => {
  it.each([
    [1, '1.0'],
    [-3, '-3.0'],
    [0, '0.0'],
    [0.5, '0.5'],
    // JavaScript writes these with an exponent, which already says they are no integer.
    [1e21, '1e+21'],
    [1e-7, '1e-7'],
  ])('%s → %s', (value, expected) => {
    expect(floatLiteral(value)).toBe(expected)
  })
})

describe('positiveInteger', () => {
  it.each([
    ['16', 16],
    [255, 255],
    ['0', null],
    ['-1', null],
    ['1.5', null],
    ['max', null],
    ['', null],
    [null, null],
    [undefined, null],
  ])('%j: %j', (value, expected) => {
    expect(positiveInteger(value)).toBe(expected)
  })
})

describe('zeroPadded', () => {
  it('fills up to the width, and cuts nothing', () => {
    expect(zeroPadded(7)).toBe('07')
    expect(zeroPadded(12)).toBe('12')
    expect(zeroPadded(123)).toBe('123')
    expect(zeroPadded(5, 4)).toBe('0005')
  })
})
