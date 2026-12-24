import { describe, expect, it } from 'vite-plus/test'

import { parseDateTimeDefault, shift, sqlTimestamp } from './date-time.js'

describe('parseDateTimeDefault', () => {
  it('reads a UTC timestamp', () => {
    expect(parseDateTimeDefault('2020-02-29T23:59:59.999Z')).toStrictEqual({
      year: 2020,
      month: 2,
      day: 29,
      hour: 23,
      minute: 59,
      second: 59,
      microsecond: 999_000,
      offsetMinutes: 0,
    })
  })

  it('reads an offset, east and west', () => {
    expect(parseDateTimeDefault('2020-01-01T12:34:56+09:00')?.offsetMinutes).toBe(540)
    expect(parseDateTimeDefault('2020-01-01T12:34:56-05:30')?.offsetMinutes).toBe(-330)
  })

  it('reads the fraction to the microsecond, rounding half to even as PostgreSQL does', () => {
    expect(parseDateTimeDefault('2020-01-01T00:00:00.5Z')?.microsecond).toBe(500_000)
    expect(parseDateTimeDefault('2020-01-01T00:00:00.1234565Z')?.microsecond).toBe(123_456)
    expect(parseDateTimeDefault('2020-01-01T00:00:00.1234575Z')?.microsecond).toBe(123_458)
    expect(parseDateTimeDefault('2020-01-01T00:00:00.12345651Z')?.microsecond).toBe(123_457)
    expect(parseDateTimeDefault('2020-01-01T00:00:00.9999995Z')?.microsecond).toBe(1_000_000)
  })

  it.each([
    '2021-02-29T00:00:00Z',
    '2020-01-01T24:00:00Z',
    '0000-01-01T00:00:00Z',
    '2020-01-01',
    '2020-01-01T00:00:00',
    'now',
  ])('rejects %j', (value) => {
    expect(parseDateTimeDefault(value)).toBeNull()
  })

  it('is null for a default that is no text', () => {
    expect(parseDateTimeDefault({ name: 'now', args: [] })).toBeNull()
    expect(parseDateTimeDefault(undefined)).toBeNull()
  })
})

describe('shift', () => {
  const moment = {
    year: 2024,
    month: 12,
    day: 31,
    hour: 23,
    minute: 59,
    second: 59,
    microsecond: 0,
    offsetMinutes: 0,
  }

  it('is the clock so many minutes behind, across the end of a year', () => {
    expect(shift(moment, -60)).toStrictEqual({
      year: 2025,
      month: 1,
      day: 1,
      hour: 0,
      minute: 59,
      second: 59,
      microsecond: 0,
    })
    expect(shift(moment, 540)).toStrictEqual({
      year: 2024,
      month: 12,
      day: 31,
      hour: 14,
      minute: 59,
      second: 59,
      microsecond: 0,
    })
  })

  it('carries a fraction rounded up to a second', () => {
    expect(shift({ ...moment, microsecond: 1_000_000 }, 0)).toStrictEqual({
      year: 2025,
      month: 1,
      day: 1,
      hour: 0,
      minute: 0,
      second: 0,
      microsecond: 0,
    })
  })
})

// Every expected text is the DEFAULT Prisma Migrate writes for the same `@default`.
describe('sqlTimestamp', () => {
  it.each([
    ['2024-01-02T03:04:05Z', '2024-01-02 03:04:05 +00:00'],
    ['2024-01-02T03:04:05+09:00', '2024-01-02 03:04:05 +09:00'],
    ['2024-01-02T03:04:05-05:30', '2024-01-02 03:04:05 -05:30'],
    ['2024-01-02T03:04:05.120Z', '2024-01-02 03:04:05.120 +00:00'],
    ['2024-01-02T03:04:05.123456Z', '2024-01-02 03:04:05.123456 +00:00'],
  ])('%s → %s', (value, expected) => {
    expect(sqlTimestamp(value)).toBe(expected)
  })

  it('is any other value as it is', () => {
    expect(sqlTimestamp('CURRENT_DATE')).toBe('CURRENT_DATE')
    expect(sqlTimestamp(1)).toBe('1')
  })
})
