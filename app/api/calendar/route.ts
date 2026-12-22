import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { createCalendarEvent, defaultCalendarRange, loadCalendar } from '@/lib/rankingDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { isIsoDate } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const defaults = defaultCalendarRange()
  const from = req.nextUrl.searchParams.get('from') || defaults.from
  const to = req.nextUrl.searchParams.get('to') || defaults.to
  if (!isIsoDate(from) || !isIsoDate(to)) {
    return NextResponse.json({ error: 'from and to must be YYYY-MM-DD' }, { status: 400 })
  }
  try {
    const supabase = createServerClient()
    const calendar = await loadCalendar(supabase, from, to)
    return NextResponse.json(calendar, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return projectErrorResponse(err)
  }
}

export async function POST(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }
  try {
    const supabase = createServerClient()
    const event = await createCalendarEvent(supabase, body as Record<string, unknown>)
    return NextResponse.json(event, { status: 201 })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
