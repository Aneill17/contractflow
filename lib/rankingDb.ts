import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { missingRelation, type ProjectRecord } from '@/lib/projects'
import {
  CALENDAR_EVENT_TYPES,
  DRAFT_STATUSES,
  RANKING_MIGRATION_HINT,
  SIGNAL_TYPES,
  applySignalToScores,
  crewTravelRank,
  currentSignalScores,
  decorateProject,
  draftDates,
  draftFollowUpEmail,
  inferCrewTravel,
  inferSignalsFromText,
  isWarmConversation,
  rankingReasonFor,
  signalFromChannel,
  signalFromOutcome,
  strikeZoneRank,
  type CalendarEventType,
  type CrewTravel,
  type DraftStatus,
  type SignalType,
  type StrikeZone,
} from '@/lib/ranking'
import { addDays, businessToday, cleanText, isIsoDate, isUuid } from '@/lib/sales'
import { callOutcomeLabel } from '@/lib/outreach'
import { listOutreachActivities, upsertOutreachActivityBestEffort } from '@/lib/outreachDb'

export class RankingSchemaError extends Error {
  status = 503
  constructor(message = RANKING_MIGRATION_HINT) {
    super(message)
    this.name = 'RankingSchemaError'
  }
}

function throwIfMissing(error: { message: string } | null) {
  if (!error) return
  if (missingRelation(error.message) || /ranking_reason|project_signals|follow_up_drafts|calendar_events|crew_arrival_date/i.test(error.message)) {
    throw new RankingSchemaError()
  }
}

function inList<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value)
}

export interface ProjectSignalRecord {
  id: string
  project_id: string
  project_company_id: string | null
  project_contact_id: string | null
  contact_id: string | null
  touchpoint_id: string | null
  conversation_id: string | null
  signal_type: SignalType
  reason: string | null
  source: string | null
  occurred_at: string
  metadata: Record<string, unknown>
  created_at: string
}

export interface FollowUpDraftRecord {
  id: string
  contact_id: string
  project_id: string | null
  project_contact_id: string | null
  conversation_id: string | null
  touchpoint_id: string | null
  subject: string
  body: string
  status: DraftStatus
  warm: boolean
  offer_visit: boolean
  suggested_send_date: string | null
  next_follow_up_date: string | null
  created_at: string
  updated_at: string
}

export interface CalendarEventRecord {
  id: string
  project_id: string | null
  contact_id: string | null
  project_contact_id: string | null
  conversation_id: string | null
  event_type: CalendarEventType
  title: string
  event_date: string
  priority: boolean
  notes: string | null
  created_at: string
  updated_at: string
}

type RankedProject = ProjectRecord & ReturnType<typeof decorateProject>

async function loadProject(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  return data as RankedProject | null
}

async function resolveProjectLink(
  supabase: SupabaseClient,
  input: {
    project_id?: string | null
    contact_id?: string | null
    project_contact_id?: string | null
  },
) {
  let projectId = input.project_id && isUuid(input.project_id) ? input.project_id : null
  let projectContactId = input.project_contact_id && isUuid(input.project_contact_id) ? input.project_contact_id : null
  const contactId = input.contact_id && isUuid(input.contact_id) ? input.contact_id : null

  if (projectContactId) {
    const link = await supabase.from('project_contacts').select('*').eq('id', projectContactId).maybeSingle()
    throwIfMissing(link.error)
    if (link.data) {
      projectId = projectId || link.data.project_id
      return {
        project_id: projectId,
        project_contact_id: link.data.id as string,
        project_company_id: link.data.project_company_id as string,
        contact_id: (link.data.contact_id as string) || contactId,
        follow_up_status: link.data.follow_up_status as string,
      }
    }
  }

  if (contactId && projectId) {
    const link = await supabase
      .from('project_contacts')
      .select('*')
      .eq('contact_id', contactId)
      .eq('project_id', projectId)
      .maybeSingle()
    throwIfMissing(link.error)
    if (link.data) {
      return {
        project_id: projectId,
        project_contact_id: link.data.id as string,
        project_company_id: link.data.project_company_id as string,
        contact_id: contactId,
        follow_up_status: link.data.follow_up_status as string,
      }
    }
  }

  if (contactId && !projectId) {
    const links = await supabase.from('project_contacts').select('*').eq('contact_id', contactId)
    throwIfMissing(links.error)
    const rows = links.data || []
    if (rows.length === 1) {
      return {
        project_id: rows[0].project_id as string,
        project_contact_id: rows[0].id as string,
        project_company_id: rows[0].project_company_id as string,
        contact_id: contactId,
        follow_up_status: rows[0].follow_up_status as string,
      }
    }
  }

  return {
    project_id: projectId,
    project_contact_id: projectContactId,
    project_company_id: null as string | null,
    contact_id: contactId,
    follow_up_status: null as string | null,
  }
}

async function namesForReason(
  supabase: SupabaseClient,
  contactId: string | null,
  companyId: string | null,
  projectName: string | null,
) {
  let personName: string | null = null
  let companyName: string | null = null
  if (contactId) {
    const contact = await supabase.from('contacts').select('name, company').eq('id', contactId).maybeSingle()
    personName = contact.data?.name || null
    companyName = contact.data?.company || null
  }
  if (companyId) {
    const company = await supabase.from('project_companies').select('name').eq('id', companyId).maybeSingle()
    if (company.data?.name) companyName = company.data.name
  }
  return { personName, companyName, projectName }
}

export async function applyProjectSignal(
  supabase: SupabaseClient,
  input: Record<string, unknown>,
) {
  const signalType = cleanText(input.signal_type) || cleanText(input.signal)
  if (!signalType || !inList(SIGNAL_TYPES, signalType)) {
    throw Object.assign(new Error(`signal_type must be one of: ${SIGNAL_TYPES.join(', ')}`), { status: 400 })
  }

  const link = await resolveProjectLink(supabase, {
    project_id: cleanText(input.project_id),
    contact_id: cleanText(input.contact_id),
    project_contact_id: cleanText(input.project_contact_id),
  })
  if (!link.project_id) throw Object.assign(new Error('project_id is required'), { status: 400 })

  const project = await loadProject(supabase, link.project_id)
  if (!project) throw Object.assign(new Error('Project not found'), { status: 404 })

  const names = await namesForReason(supabase, link.contact_id, link.project_company_id, project.name)
  const reason = cleanText(input.reason) || rankingReasonFor({
    signal: signalType,
    personName: names.personName,
    companyName: names.companyName,
    projectName: project.name,
  })

  const occurredAt = cleanText(input.occurred_at) || new Date().toISOString()
  const inserted = await supabase.from('project_signals').insert({
    project_id: link.project_id,
    project_company_id: cleanText(input.project_company_id) || link.project_company_id,
    project_contact_id: link.project_contact_id,
    contact_id: link.contact_id,
    touchpoint_id: cleanText(input.touchpoint_id),
    conversation_id: cleanText(input.conversation_id),
    signal_type: signalType,
    reason,
    source: cleanText(input.source) || 'manual',
    occurred_at: occurredAt,
    metadata: input.metadata && typeof input.metadata === 'object' ? input.metadata : {},
  }).select('*').single()
  throwIfMissing(inserted.error)
  if (inserted.error) throw new Error(inserted.error.message)

  const nextScores = applySignalToScores(currentSignalScores(project), signalType)
  const patch: Record<string, unknown> = {
    ranking_reason: reason,
    ranking_updated_at: occurredAt,
    signal_tier: nextScores.tier,
    signal_fit_score: nextScores.fit_score,
    signal_urgency_score: nextScores.urgency_score,
    signal_pain_score: nextScores.pain_score,
    signal_likelihood_score: nextScores.likelihood_score,
  }
  if (signalType === 'trades_acquiring') patch.trades_still_acquiring = true
  if (signalType === 'travelling_crew_confirmed') patch.crew_travel = 'travelling'
  if (signalType === 'housing_need_confirmed' && !project.housing_need) patch.housing_need = 'High'

  if (!project.manual_override) {
    patch.tier = nextScores.tier
    patch.fit_score = nextScores.fit_score
    patch.urgency_score = nextScores.urgency_score
    patch.pain_score = nextScores.pain_score
    patch.likelihood_score = nextScores.likelihood_score
  }

  const updated = await supabase.from('projects').update(patch).eq('id', project.id).select('*').single()
  throwIfMissing(updated.error)
  if (updated.error) throw new Error(updated.error.message)

  return {
    signal: inserted.data as ProjectSignalRecord,
    project: decorateProject(updated.data as ProjectRecord),
    applied_to_live_scores: !project.manual_override,
  }
}

export async function applySignalsBestEffort(
  supabase: SupabaseClient,
  input: Record<string, unknown>,
  signals: SignalType[],
) {
  const applied = []
  for (const signal of signals) {
    try {
      applied.push(await applyProjectSignal(supabase, { ...input, signal_type: signal }))
    } catch (err) {
      if (err instanceof RankingSchemaError) return applied
      if (err instanceof Error && /schema cache|does not exist|Could not find the table/i.test(err.message)) return applied
      if (typeof err === 'object' && err && 'status' in err && Number((err as { status: number }).status) === 400) continue
    }
  }
  return applied
}

export async function recordManualOverride(
  supabase: SupabaseClient,
  projectId: string,
  scores: {
    tier?: number
    fit_score?: number
    urgency_score?: number
    pain_score?: number
    likelihood_score?: number
    note?: string | null
  },
) {
  const project = await loadProject(supabase, projectId)
  if (!project) throw Object.assign(new Error('Project not found'), { status: 404 })
  const patch = {
    manual_override: true,
    manual_override_at: new Date().toISOString(),
    manual_override_note: scores.note || project.manual_override_note || 'Manual ranking override',
    manual_tier: scores.tier ?? project.tier,
    manual_fit_score: scores.fit_score ?? project.fit_score,
    manual_urgency_score: scores.urgency_score ?? project.urgency_score,
    manual_pain_score: scores.pain_score ?? project.pain_score,
    manual_likelihood_score: scores.likelihood_score ?? project.likelihood_score,
    tier: scores.tier ?? project.tier,
    fit_score: scores.fit_score ?? project.fit_score,
    urgency_score: scores.urgency_score ?? project.urgency_score,
    pain_score: scores.pain_score ?? project.pain_score,
    likelihood_score: scores.likelihood_score ?? project.likelihood_score,
  }
  const updated = await supabase.from('projects').update(patch).eq('id', projectId).select('*').single()
  throwIfMissing(updated.error)
  if (updated.error) throw new Error(updated.error.message)
  return decorateProject(updated.data as ProjectRecord)
}

export async function clearManualOverride(supabase: SupabaseClient, projectId: string) {
  const project = await loadProject(supabase, projectId)
  if (!project) throw Object.assign(new Error('Project not found'), { status: 404 })
  const patch: Record<string, unknown> = {
    manual_override: false,
    manual_override_at: null,
  }
  if (project.signal_tier) {
    patch.tier = project.signal_tier
    patch.fit_score = project.signal_fit_score ?? project.fit_score
    patch.urgency_score = project.signal_urgency_score ?? project.urgency_score
    patch.pain_score = project.signal_pain_score ?? project.pain_score
    patch.likelihood_score = project.signal_likelihood_score ?? project.likelihood_score
  }
  const updated = await supabase.from('projects').update(patch).eq('id', projectId).select('*').single()
  throwIfMissing(updated.error)
  if (updated.error) throw new Error(updated.error.message)
  return decorateProject(updated.data as ProjectRecord)
}

export async function listProjectSignals(supabase: SupabaseClient, projectId: string) {
  const { data, error } = await supabase
    .from('project_signals')
    .select('*')
    .eq('project_id', projectId)
    .order('occurred_at', { ascending: false })
    .limit(50)
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  return (data || []) as ProjectSignalRecord[]
}

async function loadContact(supabase: SupabaseClient, contactId: string) {
  const { data, error } = await supabase.from('contacts').select('*').eq('id', contactId).maybeSingle()
  if (error) throw new Error(error.message)
  return data as Record<string, unknown> | null
}

export async function createFollowUpDraft(
  supabase: SupabaseClient,
  input: {
    contact_id: string
    project_id?: string | null
    project_contact_id?: string | null
    conversation_id?: string | null
    touchpoint_id?: string | null
    outcome?: string | null
    summary?: string | null
    transcript?: string | null
    subject?: string | null
    body?: string | null
  },
) {
  if (!isUuid(input.contact_id)) throw Object.assign(new Error('contact_id must be a uuid'), { status: 400 })

  if (input.conversation_id) {
    const existing = await supabase.from('follow_up_drafts').select('*').eq('conversation_id', input.conversation_id).maybeSingle()
    throwIfMissing(existing.error)
    if (existing.data) return existing.data as FollowUpDraftRecord
  }
  if (input.touchpoint_id) {
    const existing = await supabase.from('follow_up_drafts').select('*').eq('touchpoint_id', input.touchpoint_id).maybeSingle()
    throwIfMissing(existing.error)
    if (existing.data) return existing.data as FollowUpDraftRecord
  }

  const contact = await loadContact(supabase, input.contact_id)
  if (!contact) throw Object.assign(new Error('Contact not found'), { status: 404 })

  const link = await resolveProjectLink(supabase, {
    project_id: input.project_id,
    contact_id: input.contact_id,
    project_contact_id: input.project_contact_id,
  })
  const project = link.project_id ? await loadProject(supabase, link.project_id) : null
  const text = [input.summary, input.transcript].filter(Boolean).join('\n')
  const warm = isWarmConversation({
    outcome: input.outcome,
    followUpStatus: link.follow_up_status,
    text,
  })
  const generated = draftFollowUpEmail({
    personName: String(contact.name || ''),
    projectName: project?.name || (typeof contact.project_name === 'string' ? contact.project_name : null),
    companyName: typeof contact.company === 'string' ? contact.company : null,
    city: project?.city_region || (typeof contact.project_location === 'string' ? contact.project_location : null),
    warm,
    summary: input.summary,
  })
  const dates = draftDates(warm)

  const inserted = await supabase.from('follow_up_drafts').insert({
    contact_id: input.contact_id,
    project_id: link.project_id,
    project_contact_id: link.project_contact_id,
    conversation_id: input.conversation_id || null,
    touchpoint_id: input.touchpoint_id || null,
    subject: input.subject || generated.subject,
    body: input.body || generated.body,
    status: 'draft',
    warm,
    offer_visit: generated.offer_visit,
    suggested_send_date: dates.suggested_send_date,
    next_follow_up_date: dates.next_follow_up_date,
  }).select('*').single()
  throwIfMissing(inserted.error)
  if (inserted.error) {
    if (/duplicate|unique/i.test(inserted.error.message) && input.conversation_id) {
      const again = await supabase.from('follow_up_drafts').select('*').eq('conversation_id', input.conversation_id).maybeSingle()
      if (again.data) return again.data as FollowUpDraftRecord
    }
    throw new Error(inserted.error.message)
  }
  return inserted.data as FollowUpDraftRecord
}

export async function createFollowUpDraftBestEffort(
  supabase: SupabaseClient,
  input: Parameters<typeof createFollowUpDraft>[1],
) {
  try {
    return await createFollowUpDraft(supabase, input)
  } catch {
    return null
  }
}

export async function listFollowUpDrafts(
  supabase: SupabaseClient,
  filters: { status?: string | null; project_id?: string | null; contact_id?: string | null; conversation_id?: string | null } = {},
) {
  let query = supabase.from('follow_up_drafts').select('*, contacts (id, name, company, email, phone)').order('suggested_send_date', { ascending: true })
  if (filters.status && inList(DRAFT_STATUSES, filters.status)) query = query.eq('status', filters.status)
  if (filters.project_id) query = query.eq('project_id', filters.project_id)
  if (filters.contact_id) query = query.eq('contact_id', filters.contact_id)
  if (filters.conversation_id) query = query.eq('conversation_id', filters.conversation_id)
  const { data, error } = await query.limit(200)
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  return data || []
}

export async function updateFollowUpDraft(
  supabase: SupabaseClient,
  id: string,
  body: Record<string, unknown>,
) {
  const patch: Record<string, unknown> = {}
  if (Object.prototype.hasOwnProperty.call(body, 'subject')) {
    const subject = cleanText(body.subject)
    if (!subject) throw Object.assign(new Error('subject is required'), { status: 400 })
    patch.subject = subject
  }
  if (Object.prototype.hasOwnProperty.call(body, 'body')) {
    const text = typeof body.body === 'string' ? body.body.trim() : ''
    if (!text) throw Object.assign(new Error('body is required'), { status: 400 })
    patch.body = text
  }
  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    const status = cleanText(body.status)
    if (!status || !inList(DRAFT_STATUSES, status)) {
      throw Object.assign(new Error(`status must be one of: ${DRAFT_STATUSES.join(', ')}`), { status: 400 })
    }
    patch.status = status
  }
  for (const key of ['suggested_send_date', 'next_follow_up_date'] as const) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) continue
    const value = cleanText(body[key])
    if (value && !isIsoDate(value)) throw Object.assign(new Error(`${key} must be YYYY-MM-DD`), { status: 400 })
    patch[key] = value
  }
  if (Object.keys(patch).length === 0) {
    const existing = await supabase.from('follow_up_drafts').select('*').eq('id', id).maybeSingle()
    throwIfMissing(existing.error)
    if (!existing.data) throw Object.assign(new Error('Draft not found'), { status: 404 })
    return existing.data as FollowUpDraftRecord
  }
  const updated = await supabase.from('follow_up_drafts').update(patch).eq('id', id).select('*').maybeSingle()
  throwIfMissing(updated.error)
  if (updated.error) throw new Error(updated.error.message)
  if (!updated.data) throw Object.assign(new Error('Draft not found'), { status: 404 })
  return updated.data as FollowUpDraftRecord
}

export async function afterLoggedCall(
  supabase: SupabaseClient,
  conversation: Record<string, unknown>,
) {
  const contactId = typeof conversation.contact_id === 'string' ? conversation.contact_id : null
  if (!contactId) return { draft: null, signals: [] as unknown[] }
  const type = String(conversation.type || '')
  const outcome = typeof conversation.outcome === 'string' ? conversation.outcome : null
  const summary = typeof conversation.summary === 'string' ? conversation.summary : null
  const transcript = typeof conversation.transcript === 'string' ? conversation.transcript : null
  const conversationId = typeof conversation.id === 'string' ? conversation.id : null

  const signals: SignalType[] = []
  const fromOutcome = signalFromOutcome(outcome)
  if (fromOutcome) signals.push(fromOutcome)
  if (type === 'meeting' || type === 'in_person') signals.push('meeting_held')
  signals.push(...inferSignalsFromText([summary, transcript].filter(Boolean).join('\n')))

  const applied = await applySignalsBestEffort(supabase, {
    contact_id: contactId,
    conversation_id: conversationId,
    source: 'conversation',
    occurred_at: conversation.created_at,
  }, Array.from(new Set(signals)))

  let draft = null
  if (type === 'call' || type === 'voicemail' || type === 'meeting' || type === 'in_person' || type === 'email') {
    draft = await createFollowUpDraftBestEffort(supabase, {
      contact_id: contactId,
      conversation_id: conversationId,
      outcome,
      summary,
      transcript,
    })
  }
  if (type === 'call' || type === 'voicemail') {
    await upsertOutreachActivityBestEffort(supabase, {
      contact_id: contactId,
      conversation_id: conversationId,
      outcome,
      summary,
    })
  }
  return { draft, signals: applied }
}

export async function afterTouchpointIngest(
  supabase: SupabaseClient,
  touchpoint: Record<string, unknown>,
  body: Record<string, unknown>,
) {
  const channel = String(touchpoint.channel || '')
  const outcome = typeof touchpoint.outcome === 'string' ? touchpoint.outcome : cleanText(body.outcome)
  const text = [touchpoint.body_summary, touchpoint.full_content, touchpoint.notes, touchpoint.subject]
    .filter((item) => typeof item === 'string')
    .join('\n')

  const explicit = cleanText(body.signal_type) || cleanText(body.signal)
  const signals: SignalType[] = []
  if (explicit && inList(SIGNAL_TYPES, explicit)) signals.push(explicit)
  if (Array.isArray(body.signals)) {
    for (const item of body.signals) {
      const value = cleanText(item)
      if (value && inList(SIGNAL_TYPES, value)) signals.push(value)
    }
  }
  const fromOutcome = signalFromOutcome(outcome)
  if (fromOutcome) signals.push(fromOutcome)
  const fromChannel = signalFromChannel(channel)
  if (fromChannel) signals.push(fromChannel)
  signals.push(...inferSignalsFromText(text))

  const applied = await applySignalsBestEffort(supabase, {
    project_id: touchpoint.project_id,
    contact_id: touchpoint.contact_id,
    project_contact_id: touchpoint.project_contact_id,
    touchpoint_id: touchpoint.id,
    conversation_id: touchpoint.conversation_id,
    source: touchpoint.source || 'touchpoints',
    occurred_at: touchpoint.occurred_at,
    reason: cleanText(body.ranking_reason) || cleanText(body.reason),
  }, Array.from(new Set(signals)))

  const nextStep = cleanText(body.next_step) || cleanText(touchpoint.extracted_next_step)
  const nextStepDate = cleanText(body.next_step_date)
  if (touchpoint.contact_id && (nextStep || nextStepDate)) {
    const patch: Record<string, unknown> = {}
    if (nextStep) patch.next_step = nextStep
    if (nextStepDate && isIsoDate(nextStepDate)) patch.next_step_date = nextStepDate
    if (Object.keys(patch).length) {
      await supabase.from('contacts').update(patch).eq('id', String(touchpoint.contact_id))
    }
  }

  let draft = null
  const contactId = typeof touchpoint.contact_id === 'string' ? touchpoint.contact_id : null
  if (contactId && (channel === 'phone' || channel === 'email' || channel === 'meeting' || channel === 'lunch_and_learn')) {
    draft = await createFollowUpDraftBestEffort(supabase, {
      contact_id: contactId,
      project_id: typeof touchpoint.project_id === 'string' ? touchpoint.project_id : null,
      project_contact_id: typeof touchpoint.project_contact_id === 'string' ? touchpoint.project_contact_id : null,
      conversation_id: typeof touchpoint.conversation_id === 'string' ? touchpoint.conversation_id : null,
      touchpoint_id: typeof touchpoint.id === 'string' ? touchpoint.id : null,
      outcome,
      summary: typeof touchpoint.body_summary === 'string' ? touchpoint.body_summary : null,
      transcript: typeof touchpoint.full_content === 'string' ? touchpoint.full_content : null,
    })
  }

  if (contactId && (channel === 'meeting' || channel === 'lunch_and_learn' || channel === 'coffee')) {
    const date = String(touchpoint.occurred_at || '').slice(0, 10)
    if (isIsoDate(date)) {
      await supabase.from('calendar_events').insert({
        project_id: touchpoint.project_id || null,
        contact_id: contactId,
        project_contact_id: touchpoint.project_contact_id || null,
        conversation_id: touchpoint.conversation_id || null,
        event_type: channel === 'lunch_and_learn' ? 'lunch_and_learn' : 'meeting',
        title: cleanText(touchpoint.subject) || `${channel.replace(/_/g, ' ')}`,
        event_date: date,
        priority: true,
        notes: cleanText(touchpoint.body_summary),
      })
    }
  }

  return { signals: applied, draft }
}

interface CallPlanPerson {
  contact_id: string
  name: string
  company: string | null
  role: string | null
  phone: string | null
  email: string | null
  project_id: string | null
  project_name: string | null
  strike_zone: StrikeZone | null
  crew_travel: CrewTravel | null
  tier: number | null
  ranking_reason: string | null
  follow_up_due: boolean
  follow_up_reason: string | null
  call_date: string | null
  suggested_rank: number
  reason: string
}

export async function loadCallPlan(supabase: SupabaseClient, date: string) {
  const projectsRes = await supabase.from('projects').select('*')
  throwIfMissing(projectsRes.error)
  if (projectsRes.error) throw new Error(projectsRes.error.message)
  const projects = ((projectsRes.data || []) as ProjectRecord[]).map((row) => decorateProject(row))
  const projectById = new Map(projects.map((row) => [row.id, row]))

  const linksRes = await supabase.from('project_contacts').select('*')
  throwIfMissing(linksRes.error)
  if (linksRes.error) throw new Error(linksRes.error.message)
  const links = linksRes.data || []

  const contactIds = Array.from(new Set(links.map((row) => String(row.contact_id))))
  const contactsRes = contactIds.length
    ? await supabase.from('contacts').select('*').in('id', contactIds)
    : { data: [], error: null }
  if (contactsRes.error) throw new Error(contactsRes.error.message)
  const contactById = new Map((contactsRes.data || []).map((row) => [String(row.id), row]))

  const dueRes = await supabase
    .from('contacts')
    .select('*')
    .not('next_step_date', 'is', null)
    .lte('next_step_date', date)
    .neq('status', 'inactive')
  if (dueRes.error) throw new Error(dueRes.error.message)
  const dueById = new Map((dueRes.data || []).map((row) => [String(row.id), row]))

  const people: CallPlanPerson[] = []
  const seen = new Set<string>()

  for (const link of links) {
    if (link.relevance === 'not_relevant') continue
    const contact = contactById.get(String(link.contact_id))
    const project = projectById.get(String(link.project_id))
    if (!contact || !project) continue
    if (contact.status === 'inactive') continue
    const due = dueById.get(String(contact.id))
    const scheduled = contact.call_date === date
    const zone = project.strike_zone
    if (!scheduled && !due && zone === 'later' && link.follow_up_status !== 'needs_follow_up') continue
    seen.add(String(contact.id))
    const travel = inferCrewTravel(project)
    people.push({
      contact_id: String(contact.id),
      name: String(contact.name || 'Unknown'),
      company: (contact.company as string) || null,
      role: (contact.role as string) || null,
      phone: (contact.phone as string) || null,
      email: (contact.email as string) || null,
      project_id: project.id,
      project_name: project.name,
      strike_zone: zone,
      crew_travel: travel,
      tier: project.tier,
      ranking_reason: project.ranking_reason || null,
      follow_up_due: !!due,
      follow_up_reason: due ? String(due.next_step || 'Follow up') : null,
      call_date: (contact.call_date as string) || null,
      suggested_rank: 0,
      reason: '',
    })
  }

  for (const due of dueRes.data || []) {
    if (seen.has(String(due.id))) continue
    people.push({
      contact_id: String(due.id),
      name: String(due.name || 'Unknown'),
      company: (due.company as string) || null,
      role: (due.role as string) || null,
      phone: (due.phone as string) || null,
      email: (due.email as string) || null,
      project_id: null,
      project_name: (due.project_name as string) || null,
      strike_zone: null,
      crew_travel: null,
      tier: null,
      ranking_reason: null,
      follow_up_due: true,
      follow_up_reason: String(due.next_step || 'Follow up'),
      call_date: (due.call_date as string) || null,
      suggested_rank: 0,
      reason: '',
    })
  }

  people.sort((a, b) => {
    const zoneA = a.strike_zone ? strikeZoneRank(a.strike_zone) : 3
    const zoneB = b.strike_zone ? strikeZoneRank(b.strike_zone) : 3
    if (zoneA !== zoneB) return zoneA - zoneB
    const travelA = a.crew_travel ? crewTravelRank(a.crew_travel) : 4
    const travelB = b.crew_travel ? crewTravelRank(b.crew_travel) : 4
    if (travelA !== travelB) return travelA - travelB
    if (a.follow_up_due !== b.follow_up_due) return a.follow_up_due ? -1 : 1
    const tierA = a.tier ?? 9
    const tierB = b.tier ?? 9
    if (tierA !== tierB) return tierA - tierB
    return a.name.localeCompare(b.name)
  })

  people.forEach((person, index) => {
    person.suggested_rank = index + 1
    const bits = [
      person.strike_zone ? (person.strike_zone === 'strike' ? 'Strike zone' : person.strike_zone === 'pre_strike' ? 'Pre-strike' : 'Later') : 'No project',
      person.crew_travel === 'travelling' ? 'travelling crew' : person.crew_travel === 'local' ? 'local crew' : null,
      person.follow_up_due ? 'follow-up due' : null,
      person.tier ? `Tier ${person.tier}` : null,
    ].filter(Boolean)
    person.reason = bits.join(' · ')
  })

  return { date, suggested: people }
}

export interface CalendarItem {
  id: string
  date: string
  kind: 'strike_start' | 'crew_arrival' | 'call' | 'call_result' | 'follow_up_email' | 'email_sent' | 'linkedin_connected' | 'linkedin_message' | 'follow_up' | 'meeting' | 'presentation' | 'lunch_and_learn' | 'visit' | 'other'
  title: string
  project_id: string | null
  project_name: string | null
  contact_id: string | null
  contact_name: string | null
  strike_zone: StrikeZone | null
  priority: boolean
  href: string | null
  detail: string | null
}

export async function loadCalendar(supabase: SupabaseClient, from: string, to: string) {
  const items: CalendarItem[] = []

  const projectsRes = await supabase.from('projects').select('*')
  throwIfMissing(projectsRes.error)
  if (projectsRes.error) throw new Error(projectsRes.error.message)
  const projects = ((projectsRes.data || []) as ProjectRecord[]).map((row) => decorateProject(row))
  const projectById = new Map(projects.map((row) => [row.id, row]))

  for (const project of projects) {
    const zone = project.strike_zone
    const priority = zone === 'strike' || project.tier === 1
    if (project.outreach_start_date && project.outreach_start_date >= from && project.outreach_start_date <= to) {
      items.push({
        id: `outreach-${project.id}`,
        date: project.outreach_start_date,
        kind: 'strike_start',
        title: `Outreach start · ${project.name}`,
        project_id: project.id,
        project_name: project.name,
        contact_id: null,
        contact_name: null,
        strike_zone: zone,
        priority,
        href: `/dashboard/projects/${project.id}`,
        detail: zone === 'strike' ? 'Strike zone' : zone === 'pre_strike' ? 'Pre-strike zone' : 'Later',
      })
    }
    if (project.crew_arrival_date && project.crew_arrival_date >= from && project.crew_arrival_date <= to) {
      items.push({
        id: `crew-${project.id}`,
        date: project.crew_arrival_date,
        kind: 'crew_arrival',
        title: `Crew arrival · ${project.name}`,
        project_id: project.id,
        project_name: project.name,
        contact_id: null,
        contact_name: null,
        strike_zone: zone,
        priority: true,
        href: `/dashboard/projects/${project.id}`,
        detail: 'Mobilization / crew arrival',
      })
    }
  }

  const callsRes = await supabase.from('contacts').select('id, name, company, call_date, project_name').not('call_date', 'is', null).gte('call_date', from).lte('call_date', to)
  if (callsRes.error) throw new Error(callsRes.error.message)
  for (const row of callsRes.data || []) {
    items.push({
      id: `call-${row.id}-${row.call_date}`,
      date: String(row.call_date),
      kind: 'call',
      title: `Call · ${row.name}`,
      project_id: null,
      project_name: row.project_name || null,
      contact_id: row.id,
      contact_name: row.name,
      strike_zone: null,
      priority: false,
      href: `/dashboard/call/${row.id}`,
      detail: row.company || null,
    })
  }

  const draftsRes = await supabase.from('follow_up_drafts').select('*, contacts (id, name)').neq('status', 'dismissed')
  throwIfMissing(draftsRes.error)
  if (!draftsRes.error) {
    for (const row of draftsRes.data || []) {
      const contact = Array.isArray(row.contacts) ? row.contacts[0] : row.contacts
      const project = row.project_id ? projectById.get(row.project_id) : null
      if (row.suggested_send_date && row.suggested_send_date >= from && row.suggested_send_date <= to) {
        items.push({
          id: `draft-${row.id}`,
          date: row.suggested_send_date,
          kind: 'follow_up_email',
          title: `Follow-up draft · ${contact?.name || 'Contact'}`,
          project_id: row.project_id,
          project_name: project?.name || null,
          contact_id: row.contact_id,
          contact_name: contact?.name || null,
          strike_zone: project?.strike_zone || null,
          priority: !!row.warm || project?.strike_zone === 'strike',
          href: '/dashboard/calendar',
          detail: row.subject,
        })
      }
      if (row.next_follow_up_date && row.next_follow_up_date >= from && row.next_follow_up_date <= to) {
        items.push({
          id: `draft-next-${row.id}`,
          date: row.next_follow_up_date,
          kind: 'follow_up',
          title: `Next follow-up · ${contact?.name || 'Contact'}`,
          project_id: row.project_id,
          project_name: project?.name || null,
          contact_id: row.contact_id,
          contact_name: contact?.name || null,
          strike_zone: project?.strike_zone || null,
          priority: !!row.warm,
          href: row.contact_id ? `/dashboard/call/${row.contact_id}` : null,
          detail: row.offer_visit ? 'Visit or presentation window' : 'Follow up',
        })
      }
    }
  }

  const eventsRes = await supabase.from('calendar_events').select('*').gte('event_date', from).lte('event_date', to)
  throwIfMissing(eventsRes.error)
  if (!eventsRes.error) {
    for (const row of eventsRes.data || []) {
      const project = row.project_id ? projectById.get(row.project_id) : null
      items.push({
        id: row.id,
        date: row.event_date,
        kind: row.event_type,
        title: row.title,
        project_id: row.project_id,
        project_name: project?.name || null,
        contact_id: row.contact_id,
        contact_name: null,
        strike_zone: project?.strike_zone || null,
        priority: !!row.priority || project?.strike_zone === 'strike',
        href: row.project_id ? `/dashboard/projects/${row.project_id}` : null,
        detail: row.notes,
      })
    }
  }

  const outreachRows = await listOutreachActivities(supabase, from, to)
  for (const row of outreachRows) {
    const contact = Array.isArray(row.contacts) ? row.contacts[0] : row.contacts
    const name = contact?.name || 'Contact'
    const project = row.project_id ? projectById.get(row.project_id) : null
    const href = row.conversation_id ? `/dashboard/calls/${row.conversation_id}` : `/dashboard/call/${row.contact_id}`
    items.push({
      id: `outreach-call-${row.id}`,
      date: row.activity_date,
      kind: 'call_result',
      title: `${callOutcomeLabel(row.call_outcome)} · ${name}`,
      project_id: row.project_id,
      project_name: project?.name || null,
      contact_id: row.contact_id,
      contact_name: name,
      strike_zone: project?.strike_zone || null,
      priority: !row.call_took_place,
      href,
      detail: row.call_took_place ? 'Call took place' : 'Call did not take place',
    })
    if (row.email_draft_body && !row.email_sent) {
      items.push({
        id: `outreach-email-draft-${row.id}`,
        date: row.activity_date,
        kind: 'follow_up_email',
        title: `Follow-up email drafted · ${name}`,
        project_id: row.project_id,
        project_name: project?.name || null,
        contact_id: row.contact_id,
        contact_name: name,
        strike_zone: project?.strike_zone || null,
        priority: false,
        href,
        detail: row.email_draft_subject || 'Draft ready to copy',
      })
    }
    if (row.email_sent) {
      items.push({
        id: `outreach-email-sent-${row.id}`,
        date: row.activity_date,
        kind: 'email_sent',
        title: `Email sent · ${name}`,
        project_id: row.project_id,
        project_name: project?.name || null,
        contact_id: row.contact_id,
        contact_name: name,
        strike_zone: project?.strike_zone || null,
        priority: false,
        href,
        detail: row.email_address || row.email_draft_subject || 'Marked sent',
      })
    }
    if (row.linkedin_draft_body && !row.linkedin_message_sent) {
      items.push({
        id: `outreach-linkedin-draft-${row.id}`,
        date: row.activity_date,
        kind: 'linkedin_message',
        title: `LinkedIn message drafted · ${name}`,
        project_id: row.project_id,
        project_name: project?.name || null,
        contact_id: row.contact_id,
        contact_name: name,
        strike_zone: project?.strike_zone || null,
        priority: false,
        href,
        detail: 'Copy and send from LinkedIn',
      })
    }
    if (row.linkedin_connected) {
      items.push({
        id: `outreach-linkedin-connected-${row.id}`,
        date: row.activity_date,
        kind: 'linkedin_connected',
        title: `LinkedIn connected · ${name}`,
        project_id: row.project_id,
        project_name: project?.name || null,
        contact_id: row.contact_id,
        contact_name: name,
        strike_zone: project?.strike_zone || null,
        priority: false,
        href,
        detail: contact?.linkedin_url || row.linkedin_url || 'Marked connected',
      })
    }
    if (row.linkedin_message_sent) {
      items.push({
        id: `outreach-linkedin-sent-${row.id}`,
        date: row.activity_date,
        kind: 'linkedin_message',
        title: `LinkedIn message sent · ${name}`,
        project_id: row.project_id,
        project_name: project?.name || null,
        contact_id: row.contact_id,
        contact_name: name,
        strike_zone: project?.strike_zone || null,
        priority: false,
        href,
        detail: 'Marked sent',
      })
    }
  }

  const convRes = await supabase
    .from('conversations')
    .select('id, contact_id, type, summary, follow_up_date, created_at, contacts (id, name)')
    .in('type', ['meeting', 'in_person'])
  if (!convRes.error) {
    for (const row of convRes.data || []) {
      const date = String(row.follow_up_date || row.created_at || '').slice(0, 10)
      if (!isIsoDate(date) || date < from || date > to) continue
      const contact = Array.isArray(row.contacts) ? row.contacts[0] : row.contacts
      items.push({
        id: `conv-${row.id}`,
        date,
        kind: row.type === 'in_person' ? 'visit' : 'meeting',
        title: `${row.type === 'in_person' ? 'Visit' : 'Meeting'} · ${contact?.name || 'Contact'}`,
        project_id: null,
        project_name: null,
        contact_id: row.contact_id,
        contact_name: contact?.name || null,
        strike_zone: null,
        priority: true,
        href: `/dashboard/calls/${row.id}`,
        detail: row.summary || null,
      })
    }
  }

  items.sort((a, b) => a.date.localeCompare(b.date) || Number(b.priority) - Number(a.priority) || a.title.localeCompare(b.title))

  const zones = {
    strike: projects.filter((row) => row.strike_zone === 'strike').length,
    pre_strike: projects.filter((row) => row.strike_zone === 'pre_strike').length,
    later: projects.filter((row) => row.strike_zone === 'later').length,
  }

  return {
    from,
    to,
    items,
    zones,
    projects: projects.map((row) => ({
      id: row.id,
      name: row.name,
      stage: row.stage,
      strike_zone: row.strike_zone,
      outreach_start_date: row.outreach_start_date || null,
      crew_arrival_date: row.crew_arrival_date || null,
      ranking_reason: row.ranking_reason || null,
      tier: row.tier,
    })),
  }
}

export async function createCalendarEvent(supabase: SupabaseClient, body: Record<string, unknown>) {
  const title = cleanText(body.title)
  const eventDate = cleanText(body.event_date)
  const eventType = cleanText(body.event_type) || 'meeting'
  if (!title) throw Object.assign(new Error('title is required'), { status: 400 })
  if (!eventDate || !isIsoDate(eventDate)) throw Object.assign(new Error('event_date must be YYYY-MM-DD'), { status: 400 })
  if (!inList(CALENDAR_EVENT_TYPES, eventType)) {
    throw Object.assign(new Error(`event_type must be one of: ${CALENDAR_EVENT_TYPES.join(', ')}`), { status: 400 })
  }
  const inserted = await supabase.from('calendar_events').insert({
    project_id: cleanText(body.project_id),
    contact_id: cleanText(body.contact_id),
    project_contact_id: cleanText(body.project_contact_id),
    conversation_id: cleanText(body.conversation_id),
    event_type: eventType,
    title,
    event_date: eventDate,
    priority: body.priority === true || body.priority === 'true',
    notes: cleanText(body.notes),
  }).select('*').single()
  throwIfMissing(inserted.error)
  if (inserted.error) throw new Error(inserted.error.message)
  return inserted.data as CalendarEventRecord
}

export function defaultCalendarRange(today = businessToday()) {
  return { from: addDays(today, -7), to: addDays(today, 45) }
}

export function rankingErrorStatus(err: unknown): number {
  if (err instanceof RankingSchemaError) return 503
  if (typeof err === 'object' && err && 'status' in err) return Number((err as { status: number }).status) || 500
  return 500
}
