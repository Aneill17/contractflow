import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { summarize, trendFor, type ActivityRow } from '@/lib/activityStats'
import { parseRange, vancouverDate, vancouverStartUtc } from '@/lib/periods'
import { addDays } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

/**
 * GET /api/activity?from=YYYY-MM-DD&to=YYYY-MM-DD&granularity=day|week|month
 * Activities in the Vancouver date range, plus stats and an 8-period trend.
 */
export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const range = parseRange(
    req.nextUrl.searchParams.get('from'),
    req.nextUrl.searchParams.get('to'),
    req.nextUrl.searchParams.get('granularity'),
  )
  if ('error' in range) return NextResponse.json({ error: range.error }, { status: 400 })

  const trendStart = range.granularity === 'month'
    ? addDays(range.from, -240)
    : range.granularity === 'week'
      ? addDays(range.from, -56)
      : addDays(range.from, -7)
  const fetchFrom = trendStart < range.from ? trendStart : range.from
  const start = vancouverStartUtc(fetchFrom)
  const end = vancouverStartUtc(addDays(range.to, 1))

  const supabase = createServerClient()
  const { data, error } = await supabase
    .from('conversations')
    .select('id, created_at, type, direction, outcome, summary, duration_sec, contact_id, contacts(name, company, project_name)')
    .gte('created_at', start.toISOString())
    .lt('created_at', end.toISOString())
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows: ActivityRow[] = (data || []).map((row) => {
    const contact = Array.isArray(row.contacts) ? row.contacts[0] : row.contacts
    return {
      id: row.id,
      created_at: row.created_at,
      type: row.type,
      direction: row.direction,
      outcome: row.outcome ?? null,
      summary: row.summary || '',
      duration_sec: row.duration_sec ?? null,
      contact_id: row.contact_id,
      contact_name: contact?.name ?? null,
      company: contact?.company ?? null,
      project_name: contact?.project_name ?? null,
    }
  })

  const inRange = rows.filter((row) => {
    const day = vancouverDate(row.created_at)
    return day >= range.from && day <= range.to
  })
  const byDay = new Map<string, ActivityRow[]>()
  for (const row of inRange) {
    const day = vancouverDate(row.created_at)
    const list = byDay.get(day) || []
    list.push(row)
    byDay.set(day, list)
  }
  const days = Array.from(byDay.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, activities]) => ({ date, activities }))

  return NextResponse.json({
    from: range.from,
    to: range.to,
    granularity: range.granularity,
    stats: summarize(inRange),
    trend: trendFor(rows, range.anchor, range.granularity),
    days,
  }, { headers: { 'Cache-Control': 'private, no-store' } })
}
