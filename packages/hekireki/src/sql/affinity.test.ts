import { describe, expect, it } from 'vite-plus/test'

import { sqliteAffinity } from './affinity.js'

describe('sqliteAffinity', () => {
  it.each([
    ['INTEGER', 'integer'],
    ['BIGINT', 'integer'],
    ['VARCHAR(255)', 'text'],
    ['CLOB', 'text'],
    ['TEXT', 'text'],
    ['REAL', 'real'],
    ['FLOAT', 'real'],
    ['DOUBLE PRECISION', 'real'],
    // `INT` is tried first: a name that holds it is an integer whatever else it holds.
    ['POINT', 'integer'],
    ['BLOB', null],
    ['NUMERIC', null],
    ['', null],
  ] as const)('reads %s as %s', (declared, affinity) => {
    expect(sqliteAffinity(declared)).toBe(affinity)
  })
})
