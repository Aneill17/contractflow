import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { findOrCreateContact } from '@/lib/crmContacts'
import { insertConversation } from '@/lib/conversationLog'
import { cleanText } from '@/lib/sales'

export const dynamic = 'force-dynamic'

/**
 * POST /api/ingest
 * Log a conversation for a contact found by contact_id, email, or linkedin_url.
 * Creates the contact when none matches. Repeating source + external_id returns
 * the existing conversation instead of inserting a duplicate.
 */
export async function POST(req: NextRequest) {
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }
  const input = body as Record<string, unknown>

  const supabase = createServerClient()
  let contact: Record<string, unknown>
  let createdContact = false
  try {
    const found = await findOrCreateContact(supabase, input)
    contact = found.contact
    createdContact = found.created
  } catch (err) {
    const status = typeof err === 'object' && err && 'status' in err ? Number((err as { status: number }).status) : 500
    const message = err instanceof Error ? err.message : 'Failed to resolve contact'
    return NextResponse.json({ error: message }, { status: status || 500 })
  }

  const logged = await insertConversation(supabase, {
    contact_id: String(contact.id),
    contract_id: cleanText(input.contract_id),
    type: cleanText(input.type),
    direction: cleanText(input.direction),
    summary: typeof input.summary === 'string' ? input.summary : '',
    next_action: cleanText(input.next_action),
    follow_up_date: cleanText(input.follow_up_date),
    actor: cleanText(input.actor) || user.name,
    how_met: cleanText(input.how_met),
    where_met: cleanText(input.where_met),
    business_card: input.business_card === true,
    source: cleanText(input.source),
    external_id: cleanText(input.external_id),
    outcome: cleanText(input.outcome),
    next_step: input.next_step as string | null | undefined,
    next_step_date: input.next_step_date as string | null | undefined,
  })

  if (!logged.ok) return NextResponse.json({ error: logged.error }, { status: logged.status })

  return NextResponse.json(
    {
      deduped: logged.deduped,
      created_contact: createdContact,
      contact,
      conversation: logged.conversation,
      contact_warning: logged.contact_warning,
    },
    { status: logged.deduped ? 200 : 201 },
  )
}
