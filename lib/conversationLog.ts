import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  CALL_OUTCOMES,
  CONVERSATION_TYPES,
  type CallOutcome,
  cleanText,
  isIsoDate,
  salesPatchFromBody,
} from '@/lib/sales'

export interface ConversationInput {
  contact_id: string
  contract_id?: string | null
  type?: string | null
  direction?: string | null
  summary?: string | null
  next_action?: string | null
  follow_up_date?: string | null
  actor?: string | null
  duration_sec?: number | null
  how_met?: string | null
  where_met?: string | null
  business_card?: boolean | null
  source?: string | null
  external_id?: string | null
  outcome?: string | null
  next_step?: string | null
  next_step_date?: string | null
}

export type ConversationLogResult =
  | { ok: true; deduped: boolean; conversation: Record<string, unknown>; contact_warning?: string }
  | { ok: false; status: number; error: string }

const SELECT = `
  *,
  contacts (id, name, company, status),
  contracts (id, reference, client_name)
`

function inList(list: readonly string[], value: string): boolean {
  return list.includes(value)
}

export async function insertConversation(
  supabase: SupabaseClient,
  input: ConversationInput,
): Promise<ConversationLogResult> {
  const contactId = cleanText(input.contact_id)
  if (!contactId) return { ok: false, status: 400, error: 'contact_id is required' }

  const type = cleanText(input.type) || 'call'
  if (!inList(CONVERSATION_TYPES, type)) {
    return { ok: false, status: 400, error: `type must be one of: ${CONVERSATION_TYPES.join(', ')}` }
  }

  const direction = cleanText(input.direction) || 'outbound'
  if (direction !== 'outbound' && direction !== 'inbound') {
    return { ok: false, status: 400, error: 'direction must be outbound or inbound' }
  }

  const source = cleanText(input.source)
  const externalId = cleanText(input.external_id)
  if ((source && !externalId) || (!source && externalId)) {
    return { ok: false, status: 400, error: 'source and external_id must be sent together' }
  }

  const followUp = cleanText(input.follow_up_date)
  if (followUp && !isIsoDate(followUp)) {
    return { ok: false, status: 400, error: 'follow_up_date must be YYYY-MM-DD' }
  }

  let outcome: CallOutcome | null = null
  if (input.outcome !== undefined && input.outcome !== null && cleanText(input.outcome)) {
    const value = cleanText(input.outcome) as string
    if (!inList(CALL_OUTCOMES, value)) {
      return { ok: false, status: 400, error: `outcome must be one of: ${CALL_OUTCOMES.join(', ')}` }
    }
    outcome = value as CallOutcome
  }

  if (source && externalId) {
    const { data: existing, error: existingError } = await supabase
      .from('conversations')
      .select(SELECT)
      .eq('source', source)
      .eq('external_id', externalId)
      .maybeSingle()
    if (existingError && !/column|schema cache/i.test(existingError.message)) {
      return { ok: false, status: 500, error: existingError.message }
    }
    if (existing) return { ok: true, deduped: true, conversation: existing as Record<string, unknown> }
  }

  const row: Record<string, unknown> = {
    contact_id: contactId,
    contract_id: cleanText(input.contract_id),
    type,
    direction,
    summary: input.summary?.trim() ?? '',
    next_action: cleanText(input.next_action),
    follow_up_date: followUp,
    actor: cleanText(input.actor) || 'Austin',
    how_met: cleanText(input.how_met),
    where_met: cleanText(input.where_met),
    business_card: input.business_card ?? false,
  }
  if (source && externalId) {
    row.source = source
    row.external_id = externalId
  }
  if (outcome) row.outcome = outcome
  if (typeof input.duration_sec === 'number' && input.duration_sec >= 0) row.duration_sec = Math.round(input.duration_sec)

  let { data, error } = await supabase.from('conversations').insert(row).select(SELECT).single()
  if (error && /outcome|duration_sec|schema cache|column/i.test(error.message)) {
    delete row.outcome
    delete row.duration_sec
    const retry = await supabase.from('conversations').insert(row).select(SELECT).single()
    data = retry.data
    error = retry.error
  }

  if (error) {
    if (error.code === '23505' && source && externalId) {
      const { data: existing } = await supabase
        .from('conversations')
        .select(SELECT)
        .eq('source', source)
        .eq('external_id', externalId)
        .maybeSingle()
      if (existing) return { ok: true, deduped: true, conversation: existing as Record<string, unknown> }
    }
    return { ok: false, status: 500, error: error.message }
  }

  let contactWarning: string | undefined
  const contactBody: Record<string, unknown> = {}
  if (outcome) contactBody.outcome = outcome
  if (input.next_step !== undefined) contactBody.next_step = input.next_step
  if (input.next_step_date !== undefined) contactBody.next_step_date = input.next_step_date
  if (Object.keys(contactBody).length > 0) {
    const { patch, error: patchError } = salesPatchFromBody(contactBody)
    if (patchError) return { ok: false, status: 400, error: patchError }
    if (outcome === 'quote_requested') {
      patch.quoted = true
      const { data: current } = await supabase
        .from('contacts')
        .select('status')
        .eq('id', contactId)
        .maybeSingle()
      if (current?.status === 'prospect') patch.status = 'quoted'
    }
    const { error: contactError } = await supabase.from('contacts').update(patch).eq('id', contactId)
    if (contactError) contactWarning = contactError.message
  }

  return {
    ok: true,
    deduped: false,
    conversation: data as Record<string, unknown>,
    contact_warning: contactWarning,
  }
}
