import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { loadOutreachActivity, updateOutreachActivity } from '@/lib/outreachDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { isUuid } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isUuid(params.id)) return NextResponse.json({ error: 'id must be a uuid' }, { status: 400 })
  try {
    const supabase = createServerClient()
    const activity = await loadOutreachActivity(supabase, { id: params.id })
    return NextResponse.json(activity, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return projectErrorResponse(err)
  }
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isUuid(params.id)) return NextResponse.json({ error: 'id must be a uuid' }, { status: 400 })
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }
  try {
    const supabase = createServerClient()
    const activity = await updateOutreachActivity(supabase, params.id, body as Record<string, unknown>, user.name || 'Austin')
    return NextResponse.json(activity)
  } catch (err) {
    return projectErrorResponse(err)
  }
}
