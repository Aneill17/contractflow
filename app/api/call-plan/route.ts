import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { loadCallPlan } from '@/lib/rankingDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { businessToday, isIsoDate } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

/** Suggested daily call order. Does not change /api/targets or existing call records. */
export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const date = req.nextUrl.searchParams.get('date') || businessToday()
  if (!isIsoDate(date)) return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 })
  try {
    const supabase = createServerClient()
    const plan = await loadCallPlan(supabase, date)
    return NextResponse.json(plan, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
