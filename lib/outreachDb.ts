import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { missingRelation } from '@/lib/projects'
import { draftFollowUpEmail, isWarmConversation } from '@/lib/ranking'
import {
  callTookPlace,
  draftLinkedInMessage,
  isCallOutcome,
  OUTREACH_MIGRATION_HINT,
} from '@/lib/outreach'
import {
  CALL_OUTCOMES,
  LINKEDIN_STATUSES,
  businessToday,
  cleanText,
  isIsoDate,
  isUuid,
  normalizeEmail,
  type CallOutcome,
  type LinkedInStatus,
} from '@/lib/sales'

export class OutreachSchemaError extends Error {
  status = 503
  constructor(message = OUTREACH_MIGRATION_HINT) {
    super(message)
    this.name = 'OutreachSchemaError'
  }
}

function missingOutreach(message: string): boolean {
  return missingRelation(message) || /outreach_activities/i.test(message)
}

function throwIfMissing(error: { message: string } | null) {
  if (!error) return
  if (missingOutreach(error.message)) throw new OutreachSchemaError()
}

export interface OutreachActivityRecord {
  id: string
  contact_id: string
  conversation_id: string | null
  project_id: string | null
  project_contact_id: string | null
  follow_up_draft_id: string | null
  activity_date: string
  call_outcome: CallOutcome | null
  call_took_place: boolean
  email_address: string | null
  email_draft_subject: string | null
  email_draft_body: string | null
  email_sent: boolean
  email_sent_at: string | null
  linkedin_url: string | null
  linkedin_draft_body: string | null
  linkedin_connected: boolean
  linkedin_connected_at: string | null
  linkedin_message_sent: boolean
  linkedin_message_sent_at: string | null
  created_at: string
  updated_at: string
}

export interface OutreachPayload extends OutreachActivityRecord {
  contact: {
    id: string
    name: string
    company: string | null
    role: string | null
    email: string | null
    phone: string | null
    linkedin_url: string | null
    linkedin_status: string | null
    project_name: string | null
    project_location: string | null
    province: string | null
  }
  project_name: string | null
}

const CONTACT_SELECT = 'id, name, company, role, email, phone, linkedin_url, linkedin_status, project_name, project_location, province'

async function createFollowUpDraftBestEffort(
  supabase: SupabaseClient,
  input: Parameters<typeof import('@/lib/rankingDb').createFollowUpDraft>[1],
) {
  try {
    const { createFollowUpDraft } = await import('@/lib/rankingDb')
    return await createFollowUpDraft(supabase, input)
  } catch {
    return null
  }
}

async function loadContact(supabase: SupabaseClient, contactId: string) {
  const { data, error } = await supabase.from('contacts').select(CONTACT_SELECT).eq('id', contactId).maybeSingle()
  if (error) throw new Error(error.message)
  return data as OutreachPayload['contact'] | null
}

async function resolveProject(
  supabase: SupabaseClient,
  contactId: string,
  projectId?: string | null,
) {
  if (projectId && isUuid(projectId)) {
    const project = await supabase.from('projects').select('id, name, city_region').eq('id', projectId).maybeSingle()
    const link = await supabase
      .from('project_contacts')
      .select('id, project_id, follow_up_status')
      .eq('contact_id', contactId)
      .eq('project_id', projectId)
      .maybeSingle()
    return {
      project_id: project.data?.id || projectId,
      project_name: project.data?.name || null,
      city: project.data?.city_region || null,
      project_contact_id: link.data?.id || null,
      follow_up_status: link.data?.follow_up_status || null,
    }
  }

  const links = await supabase.from('project_contacts').select('id, project_id, follow_up_status').eq('contact_id', contactId)
  if (links.error && !missingRelation(links.error.message)) throw new Error(links.error.message)
  const rows = links.data || []
  if (rows.length === 1) {
    const project = await supabase.from('projects').select('id, name, city_region').eq('id', rows[0].project_id).maybeSingle()
    return {
      project_id: rows[0].project_id as string,
      project_name: project.data?.name || null,
      city: project.data?.city_region || null,
      project_contact_id: rows[0].id as string,
      follow_up_status: (rows[0].follow_up_status as string) || null,
    }
  }

  return {
    project_id: null as string | null,
    project_name: null as string | null,
    city: null as string | null,
    project_contact_id: null as string | null,
    follow_up_status: null as string | null,
  }
}

async function decorate(supabase: SupabaseClient, row: OutreachActivityRecord): Promise<OutreachPayload> {
  const contact = await loadContact(supabase, row.contact_id)
  if (!contact) throw Object.assign(new Error('Contact not found'), { status: 404 })
  let projectName = contact.project_name
  if (row.project_id) {
    const project = await supabase.from('projects').select('name').eq('id', row.project_id).maybeSingle()
    if (project.data?.name) projectName = project.data.name
  }
  return { ...row, contact, project_name: projectName }
}

function draftsFor(input: {
  contact: OutreachPayload['contact']
  projectName: string | null
  city: string | null
  outcome: string | null
  followUpStatus: string | null
  summary: string | null
}) {
  const warm = isWarmConversation({
    outcome: input.outcome,
    followUpStatus: input.followUpStatus,
    text: input.summary,
  })
  const email = input.contact.email
    ? draftFollowUpEmail({
        personName: input.contact.name,
        projectName: input.projectName || input.contact.project_name,
        companyName: input.contact.company,
        city: input.city || input.contact.project_location,
        warm,
        summary: input.summary,
      })
    : null
  const linkedin = draftLinkedInMessage({
    personName: input.contact.name,
    projectName: input.projectName || input.contact.project_name,
    companyName: input.contact.company,
  })
  return { email, linkedin, warm }
}

export async function loadOutreachActivity(
  supabase: SupabaseClient,
  filters: { id?: string | null; contact_id?: string | null; conversation_id?: string | null; date?: string | null },
) {
  if (filters.id) {
    if (!isUuid(filters.id)) throw Object.assign(new Error('id must be a uuid'), { status: 400 })
    const { data, error } = await supabase.from('outreach_activities').select('*').eq('id', filters.id).maybeSingle()
    throwIfMissing(error)
    if (error) throw new Error(error.message)
    if (!data) throw Object.assign(new Error('Outreach activity not found'), { status: 404 })
    return decorate(supabase, data as OutreachActivityRecord)
  }

  let query = supabase.from('outreach_activities').select('*')
  if (filters.conversation_id) {
    if (!isUuid(filters.conversation_id)) throw Object.assign(new Error('conversation_id must be a uuid'), { status: 400 })
    query = query.eq('conversation_id', filters.conversation_id)
  } else if (filters.contact_id) {
    if (!isUuid(filters.contact_id)) throw Object.assign(new Error('contact_id must be a uuid'), { status: 400 })
    const date = filters.date && isIsoDate(filters.date) ? filters.date : businessToday()
    query = query.eq('contact_id', filters.contact_id).eq('activity_date', date)
  } else {
    throw Object.assign(new Error('contact_id or conversation_id is required'), { status: 400 })
  }

  const { data, error } = await query.order('updated_at', { ascending: false }).limit(1).maybeSingle()
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  if (!data) return null
  return decorate(supabase, data as OutreachActivityRecord)
}

export async function listOutreachActivities(
  supabase: SupabaseClient,
  from: string,
  to: string,
) {
  const { data, error } = await supabase
    .from('outreach_activities')
    .select('*, contacts (id, name, company, email, linkedin_url)')
    .gte('activity_date', from)
    .lte('activity_date', to)
    .order('activity_date', { ascending: true })
  if (error) {
    if (missingOutreach(error.message)) return []
    throw new Error(error.message)
  }
  return data || []
}

export async function upsertOutreachActivity(
  supabase: SupabaseClient,
  input: {
    contact_id: string
    conversation_id?: string | null
    project_id?: string | null
    outcome?: string | null
    summary?: string | null
    activity_date?: string | null
    log_conversation?: boolean
    actor?: string | null
  },
) {
  if (!isUuid(input.contact_id)) throw Object.assign(new Error('contact_id must be a uuid'), { status: 400 })
  const contact = await loadContact(supabase, input.contact_id)
  if (!contact) throw Object.assign(new Error('Contact not found'), { status: 404 })

  const outcome = cleanText(input.outcome)
  if (outcome && !isCallOutcome(outcome)) {
    throw Object.assign(new Error(`outcome must be one of: ${CALL_OUTCOMES.join(', ')}`), { status: 400 })
  }

  const activityDate = input.activity_date && isIsoDate(input.activity_date) ? input.activity_date : businessToday()
  const project = await resolveProject(supabase, input.contact_id, input.project_id)
  const generated = draftsFor({
    contact,
    projectName: project.project_name,
    city: project.city,
    outcome,
    followUpStatus: project.follow_up_status,
    summary: input.summary || null,
  })

  let conversationId = input.conversation_id && isUuid(input.conversation_id) ? input.conversation_id : null
  if (!conversationId && input.log_conversation) {
    const inserted = await supabase.from('conversations').insert({
      contact_id: input.contact_id,
      type: outcome === 'voicemail' ? 'voicemail' : 'call',
      direction: 'outbound',
      summary: input.summary || (outcome === 'no_answer' ? 'No answer' : outcome === 'voicemail' ? 'Left a voicemail' : 'Call logged'),
      actor: cleanText(input.actor) || 'Austin',
      outcome,
    }).select('id').single()
    if (inserted.error && /outcome|schema cache|column/i.test(inserted.error.message)) {
      const retry = await supabase.from('conversations').insert({
        contact_id: input.contact_id,
        type: outcome === 'voicemail' ? 'voicemail' : 'call',
        direction: 'outbound',
        summary: input.summary || 'Call logged',
        actor: cleanText(input.actor) || 'Austin',
      }).select('id').single()
      if (retry.error) throw new Error(retry.error.message)
      conversationId = retry.data.id
    } else if (inserted.error) {
      throw new Error(inserted.error.message)
    } else {
      conversationId = inserted.data.id
    }
  }

  let followUpDraftId: string | null = null
  if (contact.email) {
    const draft = await createFollowUpDraftBestEffort(supabase, {
      contact_id: input.contact_id,
      project_id: project.project_id,
      project_contact_id: project.project_contact_id,
      conversation_id: conversationId,
      outcome,
      summary: input.summary,
      subject: generated.email?.subject,
      body: generated.email?.body,
    })
    followUpDraftId = draft?.id || null
  }

  const existingRes = await supabase
    .from('outreach_activities')
    .select('*')
    .eq('contact_id', input.contact_id)
    .eq('activity_date', activityDate)
    .maybeSingle()
  throwIfMissing(existingRes.error)
  if (existingRes.error) throw new Error(existingRes.error.message)
  const existing = existingRes.data as OutreachActivityRecord | null

  const patch = {
    contact_id: input.contact_id,
    conversation_id: conversationId || existing?.conversation_id || null,
    project_id: project.project_id || existing?.project_id || null,
    project_contact_id: project.project_contact_id || existing?.project_contact_id || null,
    follow_up_draft_id: followUpDraftId || existing?.follow_up_draft_id || null,
    activity_date: activityDate,
    call_outcome: outcome || existing?.call_outcome || null,
    call_took_place: outcome ? callTookPlace(outcome) : existing?.call_took_place || false,
    email_address: contact.email,
    email_draft_subject: contact.email
      ? (existing?.email_draft_subject || generated.email?.subject || null)
      : null,
    email_draft_body: contact.email
      ? (existing?.email_draft_body || generated.email?.body || null)
      : null,
    linkedin_url: contact.linkedin_url,
    linkedin_draft_body: existing?.linkedin_draft_body || generated.linkedin,
  }

  if (existing) {
    const updated = await supabase.from('outreach_activities').update(patch).eq('id', existing.id).select('*').single()
    throwIfMissing(updated.error)
    if (updated.error) throw new Error(updated.error.message)
    return decorate(supabase, updated.data as OutreachActivityRecord)
  }

  const inserted = await supabase.from('outreach_activities').insert(patch).select('*').single()
  throwIfMissing(inserted.error)
  if (inserted.error) {
    if (/duplicate|unique/i.test(inserted.error.message)) {
      const again = await supabase
        .from('outreach_activities')
        .select('*')
        .eq('contact_id', input.contact_id)
        .eq('activity_date', activityDate)
        .maybeSingle()
      if (again.data) return decorate(supabase, again.data as OutreachActivityRecord)
    }
    throw new Error(inserted.error.message)
  }
  return decorate(supabase, inserted.data as OutreachActivityRecord)
}

export async function upsertOutreachActivityBestEffort(
  supabase: SupabaseClient,
  input: Parameters<typeof upsertOutreachActivity>[1],
) {
  try {
    return await upsertOutreachActivity(supabase, input)
  } catch {
    return null
  }
}

async function syncLinkedInFlags(
  supabase: SupabaseClient,
  activity: OutreachActivityRecord,
  status: LinkedInStatus,
) {
  await supabase.from('contacts').update({ linkedin_status: status }).eq('id', activity.contact_id)
  if (activity.project_contact_id && (status === 'connected' || status === 'messaged' || status === 'replied')) {
    await supabase.from('project_contacts').update({ linkedin_connected: true }).eq('id', activity.project_contact_id)
  }
}

export async function updateOutreachActivity(
  supabase: SupabaseClient,
  id: string,
  body: Record<string, unknown>,
  actor = 'Austin',
) {
  if (!isUuid(id)) throw Object.assign(new Error('id must be a uuid'), { status: 400 })
  const currentRes = await supabase.from('outreach_activities').select('*').eq('id', id).maybeSingle()
  throwIfMissing(currentRes.error)
  if (currentRes.error) throw new Error(currentRes.error.message)
  if (!currentRes.data) throw Object.assign(new Error('Outreach activity not found'), { status: 404 })
  const current = currentRes.data as OutreachActivityRecord

  const contactPatch: Record<string, unknown> = {}
  if (Object.prototype.hasOwnProperty.call(body, 'email')) {
    contactPatch.email = normalizeEmail(body.email)
  }
  if (Object.prototype.hasOwnProperty.call(body, 'linkedin_url')) {
    contactPatch.linkedin_url = cleanText(body.linkedin_url)
  }
  if (Object.keys(contactPatch).length) {
    const updatedContact = await supabase.from('contacts').update(contactPatch).eq('id', current.contact_id)
    if (updatedContact.error) throw new Error(updatedContact.error.message)
  }

  const contact = await loadContact(supabase, current.contact_id)
  if (!contact) throw Object.assign(new Error('Contact not found'), { status: 404 })

  const patch: Record<string, unknown> = {
    email_address: contact.email,
    linkedin_url: contact.linkedin_url,
  }

  if (Object.prototype.hasOwnProperty.call(body, 'email_draft_subject')) {
    patch.email_draft_subject = cleanText(body.email_draft_subject)
  }
  if (Object.prototype.hasOwnProperty.call(body, 'email_draft_body')) {
    const text = typeof body.email_draft_body === 'string' ? body.email_draft_body.trim() : ''
    patch.email_draft_body = text || null
  }
  if (Object.prototype.hasOwnProperty.call(body, 'linkedin_draft_body')) {
    const text = typeof body.linkedin_draft_body === 'string' ? body.linkedin_draft_body.trim() : ''
    if (!text) throw Object.assign(new Error('linkedin_draft_body is required'), { status: 400 })
    patch.linkedin_draft_body = text
  }

  if (contact.email && !current.email_draft_body && !patch.email_draft_body) {
    const project = await resolveProject(supabase, current.contact_id, current.project_id)
    const generated = draftsFor({
      contact,
      projectName: project.project_name,
      city: project.city,
      outcome: current.call_outcome,
      followUpStatus: project.follow_up_status,
      summary: null,
    })
    patch.email_draft_subject = generated.email?.subject || null
    patch.email_draft_body = generated.email?.body || null
    const draft = await createFollowUpDraftBestEffort(supabase, {
      contact_id: current.contact_id,
      project_id: current.project_id,
      project_contact_id: current.project_contact_id,
      conversation_id: current.conversation_id,
      outcome: current.call_outcome,
      subject: generated.email?.subject,
      body: generated.email?.body,
    })
    if (draft?.id) patch.follow_up_draft_id = draft.id
  }

  if (!contact.email) {
    patch.email_draft_subject = null
    patch.email_draft_body = null
  }

  if (!current.linkedin_draft_body && !patch.linkedin_draft_body) {
    patch.linkedin_draft_body = draftLinkedInMessage({
      personName: contact.name,
      projectName: contact.project_name,
      companyName: contact.company,
    })
  }

  const now = new Date().toISOString()

  if (body.mark_email_sent === true) {
    if (!contact.email) throw Object.assign(new Error('Add an email address before marking the email sent'), { status: 400 })
    const emailBody = (typeof patch.email_draft_body === 'string' && patch.email_draft_body)
      || current.email_draft_body
    if (!emailBody) throw Object.assign(new Error('There is no follow-up email draft to mark sent'), { status: 400 })
    patch.email_sent = true
    patch.email_sent_at = current.email_sent_at || now
    if (!current.email_sent) {
      await supabase.from('conversations').insert({
        contact_id: current.contact_id,
        type: 'email',
        direction: 'outbound',
        summary: emailBody,
        next_action: (typeof patch.email_draft_subject === 'string' && patch.email_draft_subject) || current.email_draft_subject,
        actor,
      })
    }
    if (current.follow_up_draft_id) {
      await supabase.from('follow_up_drafts').update({ status: 'approved' }).eq('id', current.follow_up_draft_id)
    } else if (current.conversation_id) {
      await supabase.from('follow_up_drafts').update({ status: 'approved' }).eq('conversation_id', current.conversation_id)
    }
  }

  if (body.mark_linkedin_connected === true) {
    patch.linkedin_connected = true
    patch.linkedin_connected_at = current.linkedin_connected_at || now
    const nextStatus: LinkedInStatus = current.linkedin_message_sent || contact.linkedin_status === 'messaged' || contact.linkedin_status === 'replied'
      ? ((contact.linkedin_status as LinkedInStatus) || 'messaged')
      : 'connected'
    if ((LINKEDIN_STATUSES as readonly string[]).includes(nextStatus)) {
      await syncLinkedInFlags(supabase, current, nextStatus === 'not_connected' || nextStatus === 'requested' ? 'connected' : nextStatus)
    }
  }

  if (body.mark_linkedin_message_sent === true) {
    const linkedinBody = (typeof patch.linkedin_draft_body === 'string' && patch.linkedin_draft_body)
      || current.linkedin_draft_body
    if (!linkedinBody) throw Object.assign(new Error('There is no LinkedIn draft to mark sent'), { status: 400 })
    patch.linkedin_message_sent = true
    patch.linkedin_message_sent_at = current.linkedin_message_sent_at || now
    patch.linkedin_connected = true
    patch.linkedin_connected_at = current.linkedin_connected_at || now
    if (!current.linkedin_message_sent) {
      await supabase.from('conversations').insert({
        contact_id: current.contact_id,
        type: 'linkedin',
        direction: 'outbound',
        summary: linkedinBody,
        actor,
      })
    }
    await syncLinkedInFlags(supabase, current, contact.linkedin_status === 'replied' ? 'replied' : 'messaged')
  }

  const updated = await supabase.from('outreach_activities').update(patch).eq('id', id).select('*').single()
  throwIfMissing(updated.error)
  if (updated.error) throw new Error(updated.error.message)
  return decorate(supabase, updated.data as OutreachActivityRecord)
}

export function outreachErrorStatus(err: unknown): number {
  if (err instanceof OutreachSchemaError) return 503
  if (typeof err === 'object' && err && 'status' in err) return Number((err as { status: number }).status) || 500
  return 500
}
