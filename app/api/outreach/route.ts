import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { loadOutreachActivity, upsertOutreachActivity } from '@/lib/outreachDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { cleanText } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const supabase = createServerClient()
    const activity = await loadOutreachActivity(supabase, {
      contact_id: cleanText(req.nextUrl.searchParams.get('contact_id')),
      conversation_id: cleanText(req.nextUrl.searchParams.get('conversation_id')),
      date: cleanText(req.nextUrl.searchParams.get('date')),
    })
    return NextResponse.json({ activity }, { headers: { 'Cache-Control': 'private, no-store' } })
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
  const contactId = cleanText((body as Record<string, unknown>).contact_id)
  if (!contactId) return NextResponse.json({ error: 'contact_id is required' }, { status: 400 })
  try {
    const supabase = createServerClient()
    const activity = await upsertOutreachActivity(supabase, {
      contact_id: contactId,
      conversation_id: cleanText((body as Record<string, unknown>).conversation_id),
      project_id: cleanText((body as Record<string, unknown>).project_id),
      outcome: cleanText((body as Record<string, unknown>).outcome),
      summary: cleanText((body as Record<string, unknown>).summary),
      activity_date: cleanText((body as Record<string, unknown>).activity_date),
      log_conversation: (body as Record<string, unknown>).log_conversation === true,
      actor: user.name || 'Austin',
    })
    return NextResponse.json(activity, { status: 201 })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
