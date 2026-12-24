import type { DMMF } from '@prisma/generator-helper'

import { zeroPadded } from '../literal/number.js'

// The timestamp of a DateTime's `@default("...")`: what it names, and how Prisma Migrate writes it
// into the DEFAULT clause.

/**
 * Reads an RFC 3339 timestamp as it may stand in `@default("...")`.
 *
 * @param value - The default as DMMF carries it.
 * @returns Its fields, the fraction as microseconds, or null when it is not a calendar timestamp.
 */
export function parseDateTimeDefault(value: DMMF.Field['default']) {
  if (typeof value !== 'string') return null
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:(Z)|([+-])(\d{2}):?(\d{2}))$/iu.exec(
      value,
    )
  if (match === null) return null
  const [, year, month, day, hour, minute, second, fraction, zulu, sign, offsetHour, offsetMinute] =
    match
  const moment = {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour),
    minute: Number(minute),
    second: Number(second),
    microsecond: roundToMicroseconds(fraction ?? ''),
    offsetMinutes:
      zulu === undefined
        ? (sign === '-' ? -1 : 1) * (Number(offsetHour) * 60 + Number(offsetMinute))
        : 0,
  }
  return isOnCalendar(moment) ? moment : null
}

// Whether there is such a moment. Date.UTC rolls an out-of-range field over into the next, so a
// timestamp that does not come back unchanged — a 30th of February, a 25th hour — is not one.
function isOnCalendar(moment: {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
  readonly second: number
}) {
  const { year, month, day, hour, minute, second } = moment
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  return (
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second
  )
}

// PostgreSQL reads a fractional second to the microsecond, rounding half to even. Rounding that to
// the column's precision happens in the database, for the literal and for what a client sends alike,
// so this is the one step to reproduce.
function roundToMicroseconds(digits: string) {
  const padded = digits.padEnd(7, '0')
  const whole = Number(padded.slice(0, 6))
  const rest = padded.slice(6)
  const isHalf = /^50*$/u.test(rest)
  const isAboveHalf = !isHalf && rest.charAt(0) >= '5'
  return isAboveHalf || (isHalf && whole % 2 === 1) ? whole + 1 : whole
}

type Moment = Exclude<ReturnType<typeof parseDateTimeDefault>, null>

/**
 * The moment `offsetMinutes` away from the timestamp's own clock, carrying a fraction rounded up
 * to a whole second into the seconds.
 */
export function shift(moment: Moment, offsetMinutes: number) {
  const carry = moment.microsecond === 1_000_000 ? 1 : 0
  const date = new Date(
    Date.UTC(
      moment.year,
      moment.month - 1,
      moment.day,
      moment.hour,
      moment.minute,
      moment.second + carry,
    ) -
      offsetMinutes * 60_000,
  )
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    microsecond: moment.microsecond % 1_000_000,
  }
}

// The fraction of a second, in milliseconds where that loses nothing, else in microseconds.
function secondFraction(microsecond: number) {
  if (microsecond === 0) return ''
  return microsecond % 1000 === 0
    ? `.${zeroPadded(microsecond / 1000, 3)}`
    : `.${zeroPadded(microsecond, 6)}`
}

/**
 * A timestamp default as Prisma Migrate writes it into the DEFAULT clause (chrono's
 * `%Y-%m-%d %H:%M:%S%.f %:z`), which every PostgreSQL date and time type accepts — the ISO form
 * with a `T` is not a valid `time`.
 *
 * @example
 * ```sql
 * -- @default("2024-01-02T03:04:05+09:00")
 * 2024-01-02 03:04:05 +09:00
 * ```
 */
export function sqlTimestamp(value: string | number | boolean) {
  const parsed = parseDateTimeDefault(value)
  if (parsed === null) return String(value)
  const clock = shift(parsed, 0)
  const fraction = secondFraction(clock.microsecond)
  const offset = Math.abs(parsed.offsetMinutes)
  const sign = parsed.offsetMinutes < 0 ? '-' : '+'
  return `${zeroPadded(clock.year, 4)}-${zeroPadded(clock.month)}-${zeroPadded(clock.day)} ${zeroPadded(clock.hour)}:${zeroPadded(clock.minute)}:${zeroPadded(clock.second)}${fraction} ${sign}${zeroPadded(Math.trunc(offset / 60))}:${zeroPadded(offset % 60)}`
}
