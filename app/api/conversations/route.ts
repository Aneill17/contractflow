import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase-admin'
import { getAuthUser } from '@/lib/auth-server'
import { insertConversation } from '@/lib/conversationLog'
import { afterLoggedCall } from '@/lib/rankingDb'

// GET /api/conversations — list, filterable by contact_id or contract_id
export async function GET(req: NextRequest) {
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()
  const { searchParams } = new URL(req.url)
  const contact_id = searchParams.get('contact_id')
  const contract_id = searchParams.get('contract_id')
  const type = searchParams.get('type')
  const from = searchParams.get('from')   // ISO date
  const to = searchParams.get('to')       // ISO date

  let query = supabase
    .from('conversations')
    .select(`
      *,
      contacts (id, name, company, status),
      contracts (id, reference, client_name)
    `)
    .order('created_at', { ascending: false })

  if (contact_id) query = query.eq('contact_id', contact_id)
  if (contract_id) query = query.eq('contract_id', contract_id)
  if (type) query = query.eq('type', type)
  if (from) query = query.gte('created_at', from)
  if (to) query = query.lte('created_at', to)

  const { data, error } = await query

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

// POST /api/conversations — create a conversation log entry
export async function POST(req: NextRequest) {
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }

  const logged = await insertConversation(supabase, {
    contact_id: body.contact_id,
    contract_id: body.contract_id,
    type: body.type,
    direction: body.direction,
    summary: body.summary,
    next_action: body.next_action,
    follow_up_date: body.follow_up_date,
    actor: body.actor || user.name,
    how_met: body.how_met,
    where_met: body.where_met,
    business_card: body.business_card,
    source: body.source,
    external_id: body.external_id,
    outcome: body.outcome,
    next_step: body.next_step,
    next_step_date: body.next_step_date,
  })

  if (!logged.ok) return NextResponse.json({ error: logged.error }, { status: logged.status })

  let follow_up_draft = null
  if (!logged.deduped) {
    try {
      const ranking = await afterLoggedCall(supabase, logged.conversation)
      follow_up_draft = ranking.draft
    } catch {
      follow_up_draft = null
    }
  }

  return NextResponse.json(
    { ...logged.conversation, contact_warning: logged.contact_warning, deduped: logged.deduped, follow_up_draft },
    { status: logged.deduped ? 200 : 201 },
  )
}
