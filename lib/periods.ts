import { addDays, businessToday, isIsoDate } from '@/lib/sales'

export const BUSINESS_TZ = 'America/Vancouver'
export type Granularity = 'day' | 'week' | 'month'

export function vancouverToday(): string {
  return businessToday(BUSINESS_TZ)
}

export function vancouverDate(timestamp: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(typeof timestamp === 'string' ? new Date(timestamp) : timestamp)
}

/** UTC instant for midnight at the start of a Vancouver calendar date. */
export function vancouverStartUtc(isoDate: string): Date {
  let utc = new Date(`${isoDate}T00:00:00Z`)
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: BUSINESS_TZ,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(utc)
    const get = (type: string) => parts.find((part) => part.type === type)?.value || '0'
    const hour = get('hour') === '24' ? '0' : get('hour')
    const asUtc = Date.UTC(+get('year'), +get('month') - 1, +get('day'), +hour, +get('minute'), +get('second'))
    const desired = Date.UTC(+isoDate.slice(0, 4), +isoDate.slice(5, 7) - 1, +isoDate.slice(8, 10), 0, 0, 0)
    utc = new Date(utc.getTime() - (asUtc - desired))
  }
  return utc
}

export function startOfWeek(iso: string): string {
  const noon = new Date(vancouverStartUtc(iso).getTime() + 12 * 60 * 60 * 1000)
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_TZ, weekday: 'short' }).format(noon)
  const index: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  const day = index[weekday] ?? 0
  const mondayOffset = day === 0 ? -6 : 1 - day
  return addDays(iso, mondayOffset)
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 8)}01`
}

export function endOfMonth(iso: string): string {
  const year = +iso.slice(0, 4)
  const month = +iso.slice(5, 7)
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${iso.slice(0, 8)}${String(last).padStart(2, '0')}`
}

export function shiftMonth(iso: string, delta: number): string {
  const year = +iso.slice(0, 4)
  const month = +iso.slice(5, 7)
  const day = +iso.slice(8, 10)
  const cursor = new Date(Date.UTC(year, month - 1 + delta, 1))
  const last = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate()
  const yy = cursor.getUTCFullYear()
  const mm = String(cursor.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(Math.min(day, last)).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function periodBounds(anchor: string, granularity: Granularity): { from: string; to: string } {
  if (granularity === 'week') {
    const from = startOfWeek(anchor)
    return { from, to: addDays(from, 6) }
  }
  if (granularity === 'month') return { from: startOfMonth(anchor), to: endOfMonth(anchor) }
  return { from: anchor, to: anchor }
}

export function shiftAnchor(anchor: string, granularity: Granularity, delta: number): string {
  if (granularity === 'week') return addDays(anchor, delta * 7)
  if (granularity === 'month') return shiftMonth(anchor, delta)
  return addDays(anchor, delta)
}

export function recentPeriods(anchor: string, granularity: Granularity, count = 8): { label: string; from: string; to: string }[] {
  const periods: { label: string; from: string; to: string }[] = []
  let cursor = anchor
  for (let i = 0; i < count; i++) {
    const bounds = periodBounds(cursor, granularity)
    periods.push({ label: periodLabel(bounds.from, granularity), ...bounds })
    cursor = shiftAnchor(bounds.from, granularity, -1)
  }
  return periods.reverse()
}

export function periodLabel(from: string, granularity: Granularity): string {
  if (granularity === 'month') {
    const [year, month] = from.split('-').map(Number)
    return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-CA', { month: 'short', timeZone: 'UTC' })
  }
  if (granularity === 'week') return from.slice(5)
  return from.slice(5)
}

export function parseRange(fromRaw: string | null, toRaw: string | null, granularityRaw: string | null): {
  from: string
  to: string
  granularity: Granularity
  anchor: string
} | { error: string } {
  const granularity: Granularity = granularityRaw === 'week' || granularityRaw === 'month' ? granularityRaw : 'day'
  const anchor = toRaw || fromRaw || vancouverToday()
  if (!isIsoDate(anchor)) return { error: 'from and to must be YYYY-MM-DD' }
  if (fromRaw && !isIsoDate(fromRaw)) return { error: 'from must be YYYY-MM-DD' }
  if (toRaw && !isIsoDate(toRaw)) return { error: 'to must be YYYY-MM-DD' }
  if (fromRaw && toRaw) {
    if (fromRaw > toRaw) return { error: 'from must be on or before to' }
    return { from: fromRaw, to: toRaw, granularity, anchor: toRaw }
  }
  const bounds = periodBounds(anchor, granularity)
  return { ...bounds, granularity, anchor }
}
