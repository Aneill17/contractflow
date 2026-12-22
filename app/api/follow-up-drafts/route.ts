import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { createFollowUpDraft, listFollowUpDrafts } from '@/lib/rankingDb'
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
    const drafts = await listFollowUpDrafts(supabase, {
      status: cleanText(req.nextUrl.searchParams.get('status')),
      project_id: cleanText(req.nextUrl.searchParams.get('project_id')),
      contact_id: cleanText(req.nextUrl.searchParams.get('contact_id')),
      conversation_id: cleanText(req.nextUrl.searchParams.get('conversation_id')),
    })
    return NextResponse.json({ drafts }, { headers: { 'Cache-Control': 'private, no-store' } })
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
    const draft = await createFollowUpDraft(supabase, {
      contact_id: contactId,
      project_id: cleanText((body as Record<string, unknown>).project_id),
      conversation_id: cleanText((body as Record<string, unknown>).conversation_id),
      outcome: cleanText((body as Record<string, unknown>).outcome),
      summary: cleanText((body as Record<string, unknown>).summary),
    })
    return NextResponse.json(draft, { status: 201 })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
