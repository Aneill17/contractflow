import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase-admin'
import { getAuthUser } from '@/lib/auth-server'
import { contactWriteFromBody } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// GET /api/contacts — list all contacts with latest conversation + contract info
export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()

  const { data: contacts, error } = await supabase
    .from('contacts')
    .select(`
      *,
      contracts (id, reference, client_name, stage),
      conversations (
        id, type, direction, summary, next_action, follow_up_date, actor, created_at
      )
    `)
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Sort conversations by created_at desc and attach latest
  const enriched = contacts.map((c: any) => {
    const sorted = [...(c.conversations || [])].sort(
      (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
    return { ...c, conversations: sorted, latest_conversation: sorted[0] ?? null }
  })

  return NextResponse.json(enriched, { headers: { 'Cache-Control': 'private, no-store' } })
}

// POST /api/contacts — create a new contact
export async function POST(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }

  const { patch, error: patchError } = contactWriteFromBody(body as Record<string, unknown>, { requireName: true })
  if (patchError) return NextResponse.json({ error: patchError }, { status: 400 })
  if (!patch.source) patch.source = 'direct'
  if (!patch.status) patch.status = 'prospect'
  if (patch.quoted === undefined) patch.quoted = false

  const { data, error } = await supabase
    .from('contacts')
    .insert(patch)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data, { status: 201 })
}
