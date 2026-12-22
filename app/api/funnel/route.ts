import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { loadFunnel } from '@/lib/projectDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { addDays, businessToday } from '@/lib/sales'
import { vancouverStartUtc } from '@/lib/periods'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const range = req.nextUrl.searchParams.get('range') || 'all'
  const today = businessToday()
  let from: Date | null = null
  let to: Date | null = null
  if (range === 'week') {
    from = vancouverStartUtc(addDays(today, -6))
    to = vancouverStartUtc(addDays(today, 1))
  } else if (range === 'month') {
    from = vancouverStartUtc(`${today.slice(0, 8)}01`)
    to = vancouverStartUtc(addDays(today, 1))
  } else if (range !== 'all') {
    return NextResponse.json({ error: 'range must be week, month, or all' }, { status: 400 })
  }

  try {
    const supabase = createServerClient()
    const funnel = await loadFunnel(supabase, from, to)
    return NextResponse.json({
      range,
      from: from ? from.toISOString() : null,
      to: to ? to.toISOString() : null,
      ...funnel,
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
