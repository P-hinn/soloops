/**
 * Conversion between wall-clock time in a named zone and UTC.
 *
 * Needed in two places: reading DTSTART with a TZID, and expanding series.
 * Series have to be computed in their original zone — across a daylight
 * saving change, "every Monday at 10" is emphatically not "every 604800000
 * milliseconds".
 */

export type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number }

/** The wall-clock parts of an instant in a given zone. */
export function partsInZone(instant: Date, timeZone: string): Wall {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts: Record<string, number> = {}
  for (const p of fmt.formatToParts(instant)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value)
  }
  return {
    y: parts.year ?? 1970,
    mo: parts.month ?? 1,
    d: parts.day ?? 1,
    h: parts.hour ?? 0,
    mi: parts.minute ?? 0,
    s: parts.second ?? 0,
  }
}

/** A zone's offset at a given instant, in milliseconds. */
export function zoneOffsetMs(instant: Date, timeZone: string): number {
  const w = partsInZone(instant, timeZone)
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - instant.getTime()
}

/**
 * Wall clock -> UTC. Two passes, because the offset itself depends on the
 * result: on transition days the first attempt returns the wrong offset.
 */
export function zonedToUtc(w: Wall, timeZone: string): Date {
  const naive = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s)
  const first = zoneOffsetMs(new Date(naive), timeZone)
  let ms = naive - first
  const second = zoneOffsetMs(new Date(ms), timeZone)
  if (second !== first) ms = naive - second
  return new Date(ms)
}

/** No zone: read it as UTC. Keeps the callers free of special cases. */
export function wallOf(instant: Date, timeZone: string | null): Wall {
  if (timeZone) {
    try {
      return partsInZone(instant, timeZone)
    } catch {
      // Unknown TZID — UTC beats nothing at all.
    }
  }
  return {
    y: instant.getUTCFullYear(),
    mo: instant.getUTCMonth() + 1,
    d: instant.getUTCDate(),
    h: instant.getUTCHours(),
    mi: instant.getUTCMinutes(),
    s: instant.getUTCSeconds(),
  }
}

export function utcOf(w: Wall, timeZone: string | null): Date {
  if (timeZone) {
    try {
      return zonedToUtc(w, timeZone)
    } catch {
      // see above
    }
  }
  return new Date(Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s))
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * A period as two instants: `[from, to)`.
 *
 * A bare date means the whole calendar day in the given zone, and `to` is
 * inclusive — "until the 31st" includes the 31st. `new Date('2026-10-31')`
 * is midnight UTC, which dropped the last day and cut every day at 01:00 or
 * 02:00 local time. A full timestamp is taken as it stands.
 */
export function periodBounds(from: string, to: string, timeZone: string): { gte: Date; lt: Date } {
  return { gte: dayStart(from, timeZone, 0), lt: dayStart(to, timeZone, 1) }
}

function dayStart(value: string, timeZone: string, addDays: number): Date {
  const m = DATE_ONLY.exec(value)
  if (!m) {
    // A timestamp: as given. `to` stays inclusive of that very instant.
    const instant = new Date(value)
    return addDays ? new Date(instant.getTime() + 1) : instant
  }
  // The zone handles the overflow: the 32nd of October is the 1st of November.
  return zonedToUtc(
    { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) + addDays, h: 0, mi: 0, s: 0 },
    timeZone,
  )
}
