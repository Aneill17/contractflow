import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadContactIdentities, matchContact, type ContactIdentity } from '@/lib/crmContacts'
import {
  COMPANY_CONTRACT_STATUSES,
  COMPANY_SIDES,
  FOLLOW_UP_STATUSES,
  HOUSING_NEEDS,
  LUNCH_AND_LEARN_STATUSES,
  MIGRATION_HINT,
  PIPELINE_BUCKETS,
  PRESENTATION_STATUSES,
  PROJECT_STAGES,
  QUOTE_STATUSES,
  RELEVANCE_LEVELS,
  TOUCHPOINT_CHANNELS,
  companiesMatch,
  inList,
  missingRelation,
  scoreValue,
  sideFromLabel,
  stageFromLabel,
  type CompanySide,
  type ProjectCompanyRecord,
  type ProjectContactRecord,
  type ProjectRecord,
} from '@/lib/projects'
import { cleanText, isIsoDate, isUuid, normalizeEmail } from '@/lib/sales'
import { CREW_TRAVEL, STRIKE_ZONES, decorateProject } from '@/lib/ranking'
import { afterTouchpointIngest, listFollowUpDrafts, listProjectSignals, recordManualOverride } from '@/lib/rankingDb'
import projectsSeed from '@/data/bc-ab-projects.json'
import contactsSeed from '@/data/priority-project-contacts.json'

export class ProjectSchemaError extends Error {
  status = 503
  constructor(message = MIGRATION_HINT) {
    super(message)
    this.name = 'ProjectSchemaError'
  }
}

function throwIfMissing(error: { message: string } | null) {
  if (error && missingRelation(error.message)) throw new ProjectSchemaError()
}

function readPresent(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

export function projectPatchFromBody(body: Record<string, unknown>, { requireName }: { requireName: boolean }) {
  const patch: Record<string, unknown> = {}

  if (readPresent(body, 'name') || requireName) {
    const name = cleanText(body.name)
    if (!name) return { patch: {}, error: 'name is required' }
    patch.name = name
  }

  for (const key of [
    'external_id',
    'city_region',
    'sector',
    'est_value',
    'start_completion_window',
    'owner_proponent',
    'primary_gcs',
    'known_subtrades',
    'why_crews_needed',
    'source_url',
    'notes',
    'latest_update',
  ] as const) {
    if (!readPresent(body, key)) continue
    patch[key] = cleanText(body[key])
  }

  if (readPresent(body, 'province')) {
    const value = cleanText(body.province)
    if (value && value !== 'BC' && value !== 'AB') return { patch: {}, error: 'province must be BC or AB' }
    patch.province = value
  }

  if (readPresent(body, 'stage')) {
    const stage = stageFromLabel(body.stage)
    if (!stage) return { patch: {}, error: `stage must be one of: ${PROJECT_STAGES.join(', ')}` }
    patch.stage = stage
  }

  if (readPresent(body, 'housing_need')) {
    const value = cleanText(body.housing_need)
    if (value && !inList(HOUSING_NEEDS, value)) return { patch: {}, error: 'housing_need must be High or Medium' }
    patch.housing_need = value
  }

  for (const key of ['tier', 'fit_score', 'urgency_score', 'pain_score', 'likelihood_score'] as const) {
    if (!readPresent(body, key)) continue
    const scored = scoreValue(body[key], key === 'tier' ? 3 : 3)
    if (scored === null) return { patch: {}, error: `${key} must be an integer from 1 to 5` }
    patch[key] = scored
  }

  for (const key of ['outreach_start_date', 'crew_arrival_date'] as const) {
    if (!readPresent(body, key)) continue
    const value = cleanText(body[key])
    if (value && !isIsoDate(value)) return { patch: {}, error: `${key} must be YYYY-MM-DD` }
    patch[key] = value
  }

  if (readPresent(body, 'crew_travel')) {
    const value = cleanText(body.crew_travel)
    if (value && !inList(CREW_TRAVEL, value)) return { patch: {}, error: `crew_travel must be one of: ${CREW_TRAVEL.join(', ')}` }
    patch.crew_travel = value
  }

  if (readPresent(body, 'strike_zone_override')) {
    const value = cleanText(body.strike_zone_override)
    if (value && !inList(STRIKE_ZONES, value)) return { patch: {}, error: `strike_zone_override must be one of: ${STRIKE_ZONES.join(', ')}` }
    patch.strike_zone_override = value
  }

  if (readPresent(body, 'trades_still_acquiring')) {
    patch.trades_still_acquiring = body.trades_still_acquiring === true || body.trades_still_acquiring === 'true'
  }

  if (readPresent(body, 'ranking_reason')) patch.ranking_reason = cleanText(body.ranking_reason)
  if (readPresent(body, 'manual_override_note')) patch.manual_override_note = cleanText(body.manual_override_note)

  return { patch }
}

export async function listProjects(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .order('tier', { ascending: true })
    .order('total_score', { ascending: false })
    .order('name', { ascending: true })
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  return ((data || []) as ProjectRecord[]).map((row) => decorateProject(row))
}

export async function getProject(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  return data ? decorateProject(data as ProjectRecord) : null
}

async function findProjectByExternalId(supabase: SupabaseClient, externalId: string) {
  const { data, error } = await supabase.from('projects').select('*').eq('external_id', externalId).maybeSingle()
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  return data ? decorateProject(data as ProjectRecord) : null
}

export async function upsertProjectCompanies(
  supabase: SupabaseClient,
  projectId: string,
  companies: { name: string; side: CompanySide }[],
) {
  if (companies.length === 0) return [] as ProjectCompanyRecord[]
  const existingRes = await supabase.from('project_companies').select('*').eq('project_id', projectId)
  throwIfMissing(existingRes.error)
  if (existingRes.error) throw new Error(existingRes.error.message)
  const existing = (existingRes.data || []) as ProjectCompanyRecord[]
  const saved: ProjectCompanyRecord[] = [...existing]

  for (const company of companies) {
    const match = saved.find((row) => row.side === company.side && companiesMatch(row.name, company.name))
    if (match) continue
    const { data, error } = await supabase
      .from('project_companies')
      .insert({ project_id: projectId, name: company.name, side: company.side })
      .select('*')
      .single()
    if (error) {
      if (/duplicate|unique/i.test(error.message)) continue
      throw new Error(error.message)
    }
    saved.push(data as ProjectCompanyRecord)
  }
  return saved
}

export async function createProject(supabase: SupabaseClient, body: Record<string, unknown>) {
  const { patch, error } = projectPatchFromBody(body, { requireName: true })
  if (error) throw Object.assign(new Error(error), { status: 400 })
  const { data, error: insertError } = await supabase.from('projects').insert(patch).select('*').single()
  throwIfMissing(insertError)
  if (insertError) throw new Error(insertError.message)
  const project = decorateProject(data as ProjectRecord)
  const companies = Array.isArray(body.companies) ? body.companies : []
  const parsed = companies
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const item = row as Record<string, unknown>
      const name = cleanText(item.name)
      const side = sideFromLabel(item.side)
      if (!name || !side) return null
      return { name, side }
    })
    .filter((row): row is { name: string; side: CompanySide } => !!row)
  if (parsed.length) await upsertProjectCompanies(supabase, project.id, parsed)
  return project
}

export async function updateProject(supabase: SupabaseClient, id: string, body: Record<string, unknown>) {
  const { patch, error } = projectPatchFromBody(body, { requireName: false })
  if (error) throw Object.assign(new Error(error), { status: 400 })

  const scoreKeys = ['tier', 'fit_score', 'urgency_score', 'pain_score', 'likelihood_score'] as const
  const recordingManual = body.record_manual === true || body.record_manual === 'true'
  if (recordingManual && scoreKeys.some((key) => Object.prototype.hasOwnProperty.call(patch, key))) {
    try {
      const scores = patch as Record<string, unknown>
      return await recordManualOverride(supabase, id, {
        tier: typeof scores.tier === 'number' ? scores.tier : undefined,
        fit_score: typeof scores.fit_score === 'number' ? scores.fit_score : undefined,
        urgency_score: typeof scores.urgency_score === 'number' ? scores.urgency_score : undefined,
        pain_score: typeof scores.pain_score === 'number' ? scores.pain_score : undefined,
        likelihood_score: typeof scores.likelihood_score === 'number' ? scores.likelihood_score : undefined,
        note: cleanText(body.manual_override_note),
      })
    } catch (err) {
      if (!(err instanceof Error) || !/ranking_reason|manual_override|schema cache|does not exist/i.test(err.message)) {
        throw err
      }
    }
  }

  if (Object.keys(patch).length === 0) {
    const existing = await getProject(supabase, id)
    if (!existing) throw Object.assign(new Error('Project not found'), { status: 404 })
    return existing
  }
  const { data, error: updateError } = await supabase.from('projects').update(patch).eq('id', id).select('*').maybeSingle()
  throwIfMissing(updateError)
  if (updateError) {
    if (/outreach_start_date|crew_arrival_date|crew_travel|strike_zone_override|trades_still_acquiring|ranking_reason/i.test(updateError.message)) {
      const fallback = { ...patch }
      for (const key of [
        'outreach_start_date',
        'crew_arrival_date',
        'crew_travel',
        'strike_zone_override',
        'trades_still_acquiring',
        'ranking_reason',
        'manual_override_note',
      ]) {
        delete fallback[key]
      }
      if (Object.keys(fallback).length === 0) {
        const existing = await getProject(supabase, id)
        if (!existing) throw Object.assign(new Error('Project not found'), { status: 404 })
        return existing
      }
      const retry = await supabase.from('projects').update(fallback).eq('id', id).select('*').maybeSingle()
      throwIfMissing(retry.error)
      if (retry.error) throw new Error(retry.error.message)
      if (!retry.data) throw Object.assign(new Error('Project not found'), { status: 404 })
      return decorateProject(retry.data as ProjectRecord)
    }
    throw new Error(updateError.message)
  }
  if (!data) throw Object.assign(new Error('Project not found'), { status: 404 })
  return decorateProject(data as ProjectRecord)
}

async function ensureContact(
  supabase: SupabaseClient,
  identities: ContactIdentity[],
  input: Record<string, unknown>,
): Promise<{ contact: ContactIdentity; created: boolean }> {
  const matched = matchContact(identities, input, 'email-or-name')
  if (matched) return { contact: matched, created: false }

  const name = cleanText(input.name)
  if (!name) throw Object.assign(new Error('Name is required to create a contact'), { status: 400 })

  const insert: Record<string, unknown> = {
    name,
    company: cleanText(input.company),
    role: cleanText(input.role),
    phone: cleanText(input.phone),
    email: normalizeEmail(input.email),
    source: 'cold',
    status: 'prospect',
  }
  const linkedin = cleanText(input.linkedin_url)
  if (linkedin) insert.linkedin_url = linkedin
  const opener = cleanText(input.suggested_opener)
  if (opener) insert.suggested_opener = opener
  const sourceUrl = cleanText(input.source_url)
  if (sourceUrl) insert.source_url = sourceUrl
  const province = cleanText(input.province)
  if (province === 'BC' || province === 'AB') insert.province = province
  const projectName = cleanText(input.project_name)
  if (projectName) insert.project_name = projectName
  const location = cleanText(input.project_location) || cleanText(input.office_location)
  if (location) insert.project_location = location
  const notes = cleanText(input.notes) || cleanText(input.warm_path_note)
  if (notes) insert.notes = notes

  const { data, error } = await supabase
    .from('contacts')
    .insert(insert)
    .select('id, name, company, email, linkedin_url, created_at')
    .single()
  if (error) {
    if (/linkedin_url|suggested_opener|source_url|province|project_name|project_location/i.test(error.message)) {
      const fallback = await supabase
        .from('contacts')
        .insert({
          name,
          company: insert.company,
          role: insert.role,
          phone: insert.phone,
          email: insert.email,
          source: 'cold',
          status: 'prospect',
        })
        .select('id, name, company, email, created_at')
        .single()
      if (fallback.error) throw new Error(fallback.error.message)
      const created = { ...(fallback.data as ContactIdentity), linkedin_url: null }
      identities.push(created)
      return { contact: created, created: true }
    }
    throw new Error(error.message)
  }
  const created = data as ContactIdentity
  identities.push(created)
  return { contact: created, created: true }
}

async function findOrCreateCompany(
  supabase: SupabaseClient,
  projectId: string,
  name: string,
  side: CompanySide,
) {
  const { data, error } = await supabase.from('project_companies').select('*').eq('project_id', projectId)
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  const existing = ((data || []) as ProjectCompanyRecord[]).find(
    (row) => row.side === side && companiesMatch(row.name, name),
  )
  if (existing) return existing
  const inserted = await supabase
    .from('project_companies')
    .insert({ project_id: projectId, name, side })
    .select('*')
    .single()
  if (inserted.error) throw new Error(inserted.error.message)
  return inserted.data as ProjectCompanyRecord
}

export async function linkProjectContact(
  supabase: SupabaseClient,
  identities: ContactIdentity[],
  input: Record<string, unknown>,
) {
  const projectId = cleanText(input.project_id)
  if (!projectId || !isUuid(projectId)) throw Object.assign(new Error('project_id must be a uuid'), { status: 400 })
  const project = await getProject(supabase, projectId)
  if (!project) throw Object.assign(new Error('Project not found'), { status: 404 })

  const side = sideFromLabel(input.side) || 'gc'
  const companyName = cleanText(input.company) || 'Unknown company'
  const company = input.project_company_id && isUuid(String(input.project_company_id))
    ? ((await supabase.from('project_companies').select('*').eq('id', String(input.project_company_id)).maybeSingle()).data as ProjectCompanyRecord | null)
    : await findOrCreateCompany(supabase, projectId, companyName, side)
  if (!company) throw Object.assign(new Error('Company not found'), { status: 404 })

  let contactId = cleanText(input.contact_id)
  let createdContact = false
  if (contactId) {
    if (!isUuid(contactId)) throw Object.assign(new Error('contact_id must be a uuid'), { status: 400 })
  } else {
    const ensured = await ensureContact(supabase, identities, {
      ...input,
      company: company.name,
      project_name: project.name,
      province: project.province,
      project_location: project.city_region,
    })
    contactId = ensured.contact.id
    createdContact = ensured.created
  }

  const existing = await supabase
    .from('project_contacts')
    .select('*')
    .eq('project_id', projectId)
    .eq('contact_id', contactId)
    .maybeSingle()
  throwIfMissing(existing.error)
  if (existing.error) throw new Error(existing.error.message)

  const overlay: Record<string, unknown> = {
    project_company_id: company.id,
  }
  if (cleanText(input.relevance) && inList(RELEVANCE_LEVELS, String(input.relevance))) overlay.relevance = input.relevance
  if (cleanText(input.follow_up_status) && inList(FOLLOW_UP_STATUSES, String(input.follow_up_status))) {
    overlay.follow_up_status = input.follow_up_status
  }
  if (cleanText(input.pipeline_bucket) && inList(PIPELINE_BUCKETS, String(input.pipeline_bucket))) {
    overlay.pipeline_bucket = input.pipeline_bucket
  }
  if (readPresent(input, 'warm_path_note')) overlay.warm_path_note = cleanText(input.warm_path_note)
  if (cleanText(input.referred_by_contact_id) && isUuid(String(input.referred_by_contact_id))) {
    overlay.referred_by_contact_id = input.referred_by_contact_id
  }
  if (readPresent(input, 'referral_discount_note')) overlay.referral_discount_note = cleanText(input.referral_discount_note)

  if (existing.data) {
    const { data, error } = await supabase
      .from('project_contacts')
      .update(overlay)
      .eq('id', existing.data.id)
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    return { project_contact: data as ProjectContactRecord, created_contact: createdContact, created_link: false }
  }

  const { data, error } = await supabase
    .from('project_contacts')
    .insert({
      project_id: projectId,
      project_company_id: company.id,
      contact_id: contactId,
      relevance: overlay.relevance || 'medium',
      follow_up_status: overlay.follow_up_status || 'never_spoken_to',
      pipeline_bucket: overlay.pipeline_bucket || 'new_leads',
      warm_path_note: overlay.warm_path_note || null,
      referred_by_contact_id: overlay.referred_by_contact_id || null,
      referral_discount_note: overlay.referral_discount_note || null,
    })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return { project_contact: data as ProjectContactRecord, created_contact: createdContact, created_link: true }
}

export async function loadProjectDetail(supabase: SupabaseClient, id: string) {
  const project = await getProject(supabase, id)
  if (!project) return null

  const companiesRes = await supabase.from('project_companies').select('*').eq('project_id', id).order('name')
  throwIfMissing(companiesRes.error)
  if (companiesRes.error) throw new Error(companiesRes.error.message)

  const linksRes = await supabase.from('project_contacts').select('*').eq('project_id', id)
  throwIfMissing(linksRes.error)
  if (linksRes.error) throw new Error(linksRes.error.message)

  const links = (linksRes.data || []) as ProjectContactRecord[]
  const contactIds = Array.from(new Set(links.map((row) => row.contact_id)))
  let contacts: Record<string, unknown>[] = []
  if (contactIds.length) {
    const contactsRes = await supabase.from('contacts').select('*').in('id', contactIds)
    if (contactsRes.error) throw new Error(contactsRes.error.message)
    contacts = (contactsRes.data || []) as Record<string, unknown>[]
  }
  const contactById = new Map(contacts.map((row) => [String(row.id), row]))

  const companies = ((companiesRes.data || []) as ProjectCompanyRecord[]).map((company) => ({
    ...company,
    people: links
      .filter((link) => link.project_company_id === company.id)
      .map((link) => ({
        ...link,
        contact: contactById.get(link.contact_id) || null,
      })),
  }))

  const contractsRes = await supabase
    .from('contracts')
    .select('id, reference, client_name, contact_name, stage, location')
    .order('created_at', { ascending: false })
    .limit(200)
  const contracts = contractsRes.error ? [] : (contractsRes.data || [])

  let signals: unknown[] = []
  let drafts: unknown[] = []
  try {
    signals = await listProjectSignals(supabase, id)
  } catch {
    signals = []
  }
  try {
    drafts = await listFollowUpDrafts(supabase, { project_id: id })
  } catch {
    drafts = []
  }

  return { project, companies, contracts, signals, drafts }
}

export function companyPatchFromBody(body: Record<string, unknown>) {
  const patch: Record<string, unknown> = {}
  if (readPresent(body, 'name')) {
    const name = cleanText(body.name)
    if (!name) return { patch: {}, error: 'name is required' }
    patch.name = name
  }
  if (readPresent(body, 'side')) {
    const side = sideFromLabel(body.side)
    if (!side) return { patch: {}, error: `side must be one of: ${COMPANY_SIDES.join(', ')}` }
    patch.side = side
  }
  if (readPresent(body, 'lunch_and_learn_status')) {
    const value = cleanText(body.lunch_and_learn_status)
    if (!value || !inList(LUNCH_AND_LEARN_STATUSES, value)) {
      return { patch: {}, error: `lunch_and_learn_status must be one of: ${LUNCH_AND_LEARN_STATUSES.join(', ')}` }
    }
    patch.lunch_and_learn_status = value
  }
  if (readPresent(body, 'presentation_status')) {
    const value = cleanText(body.presentation_status)
    if (!value || !inList(PRESENTATION_STATUSES, value)) {
      return { patch: {}, error: `presentation_status must be one of: ${PRESENTATION_STATUSES.join(', ')}` }
    }
    patch.presentation_status = value
  }
  if (readPresent(body, 'quote_status')) {
    const value = cleanText(body.quote_status)
    if (!value || !inList(QUOTE_STATUSES, value)) {
      return { patch: {}, error: `quote_status must be one of: ${QUOTE_STATUSES.join(', ')}` }
    }
    patch.quote_status = value
  }
  if (readPresent(body, 'contract_status')) {
    const value = cleanText(body.contract_status)
    if (!value || !inList(COMPANY_CONTRACT_STATUSES, value)) {
      return { patch: {}, error: `contract_status must be one of: ${COMPANY_CONTRACT_STATUSES.join(', ')}` }
    }
    patch.contract_status = value
  }
  if (readPresent(body, 'quote_contract_id')) {
    const value = cleanText(body.quote_contract_id)
    if (value && !isUuid(value)) return { patch: {}, error: 'quote_contract_id must be a uuid' }
    patch.quote_contract_id = value
  }
  if (readPresent(body, 'notes')) patch.notes = cleanText(body.notes)
  return { patch }
}

export function projectContactPatchFromBody(body: Record<string, unknown>) {
  const patch: Record<string, unknown> = {}
  if (readPresent(body, 'relevance')) {
    const value = cleanText(body.relevance)
    if (!value || !inList(RELEVANCE_LEVELS, value)) {
      return { patch: {}, error: `relevance must be one of: ${RELEVANCE_LEVELS.join(', ')}` }
    }
    patch.relevance = value
  }
  if (readPresent(body, 'follow_up_status')) {
    const value = cleanText(body.follow_up_status)
    if (!value || !inList(FOLLOW_UP_STATUSES, value)) {
      return { patch: {}, error: `follow_up_status must be one of: ${FOLLOW_UP_STATUSES.join(', ')}` }
    }
    patch.follow_up_status = value
  }
  if (readPresent(body, 'pipeline_bucket')) {
    const value = cleanText(body.pipeline_bucket)
    if (!value || !inList(PIPELINE_BUCKETS, value)) {
      return { patch: {}, error: `pipeline_bucket must be one of: ${PIPELINE_BUCKETS.join(', ')}` }
    }
    patch.pipeline_bucket = value
  }
  if (readPresent(body, 'called_count')) {
    const num = typeof body.called_count === 'number' ? body.called_count : Number(body.called_count)
    if (!Number.isInteger(num) || num < 0) return { patch: {}, error: 'called_count must be a non-negative integer' }
    patch.called_count = num
  }
  for (const key of ['emailed', 'linkedin_connected', 'coffee_1on1', 'lunch_and_learn_asked'] as const) {
    if (!readPresent(body, key)) continue
    patch[key] = body[key] === true || body[key] === 'true'
  }
  for (const key of ['last_called_at', 'last_emailed_at'] as const) {
    if (!readPresent(body, key)) continue
    patch[key] = cleanText(body[key])
  }
  if (readPresent(body, 'warm_path_note')) patch.warm_path_note = cleanText(body.warm_path_note)
  if (readPresent(body, 'referral_discount_note')) patch.referral_discount_note = cleanText(body.referral_discount_note)
  if (readPresent(body, 'project_company_id')) {
    const value = cleanText(body.project_company_id)
    if (value && !isUuid(value)) return { patch: {}, error: 'project_company_id must be a uuid' }
    patch.project_company_id = value
  }
  return { patch }
}

export async function bulkUpsertProjects(supabase: SupabaseClient, rows: unknown[]) {
  const results: { index: number; id: string; action: 'created' | 'updated'; name: string; external_id: string | null }[] = []
  const errors: { index: number; error: string }[] = []

  for (let index = 0; index < rows.length; index++) {
    const raw = rows[index]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push({ index, error: 'Each project must be an object' })
      continue
    }
    const item = raw as Record<string, unknown>
    try {
      const externalId = cleanText(item.external_id)
      const existing = externalId ? await findProjectByExternalId(supabase, externalId) : null
      let project: ProjectRecord
      let action: 'created' | 'updated'
      if (existing) {
        project = await updateProject(supabase, existing.id, item)
        action = 'updated'
      } else {
        project = await createProject(supabase, item)
        action = 'created'
      }
      const companies = Array.isArray(item.companies) ? item.companies : []
      const parsed = companies
        .map((row) => {
          if (!row || typeof row !== 'object') return null
          const company = row as Record<string, unknown>
          const name = cleanText(company.name)
          const side = sideFromLabel(company.side)
          if (!name || !side) return null
          return { name, side }
        })
        .filter((row): row is { name: string; side: CompanySide } => !!row)
      if (parsed.length) await upsertProjectCompanies(supabase, project.id, parsed)
      results.push({
        index,
        id: project.id,
        action,
        name: project.name,
        external_id: project.external_id,
      })
    } catch (err) {
      if (err instanceof ProjectSchemaError) throw err
      errors.push({ index, error: err instanceof Error ? err.message : 'Failed to upsert project' })
    }
  }

  return { results, errors }
}

type SeedProject = {
  external_id: string
  name: string
  companies?: { name: string; side: CompanySide }[]
  [key: string]: unknown
}

type SeedContact = {
  project_external_ids: string[]
  side: CompanySide
  company: string
  name: string
  [key: string]: unknown
}

export async function seedVerifiedProjects(supabase: SupabaseClient) {
  const projects = (projectsSeed as { projects: SeedProject[] }).projects
  const contacts = (contactsSeed as { contacts: SeedContact[] }).contacts
  const bulk = await bulkUpsertProjects(supabase, projects)
  const listed = await listProjects(supabase)
  const byExternal = new Map(listed.filter((row) => row.external_id).map((row) => [row.external_id as string, row]))

  const identities = await loadContactIdentities(supabase)
  let contactsCreated = 0
  let contactsLinked = 0
  let contactsMatched = 0
  const contactErrors: { name: string; error: string }[] = []

  for (const person of contacts) {
    for (const externalId of person.project_external_ids || []) {
      const project = byExternal.get(externalId)
      if (!project) {
        contactErrors.push({ name: person.name, error: `Project ${externalId} was not seeded` })
        continue
      }
      try {
        const linked = await linkProjectContact(supabase, identities, {
          ...person,
          project_id: project.id,
          project_name: project.name,
          province: project.province,
        })
        if (linked.created_contact) contactsCreated += 1
        else contactsMatched += 1
        if (linked.created_link) contactsLinked += 1
      } catch (err) {
        contactErrors.push({ name: person.name, error: err instanceof Error ? err.message : 'Failed to link contact' })
      }
    }
  }

  return {
    projects_created: bulk.results.filter((row) => row.action === 'created').length,
    projects_updated: bulk.results.filter((row) => row.action === 'updated').length,
    project_errors: bulk.errors,
    contacts_created: contactsCreated,
    contacts_matched_existing: contactsMatched,
    contacts_linked: contactsLinked,
    contact_errors: contactErrors,
    totals: { projects: projects.length, contacts: contacts.length },
  }
}

export async function ingestTouchpoint(supabase: SupabaseClient, input: Record<string, unknown>) {
  const channel = cleanText(input.channel) || cleanText(input.type)
  if (!channel || !inList(TOUCHPOINT_CHANNELS, channel)) {
    throw Object.assign(new Error(`channel must be one of: ${TOUCHPOINT_CHANNELS.join(', ')}`), { status: 400 })
  }

  const source = cleanText(input.source)
  const externalId = cleanText(input.external_id)
  if (source && externalId) {
    const existing = await supabase
      .from('touchpoints')
      .select('*')
      .eq('source', source)
      .eq('external_id', externalId)
      .maybeSingle()
    throwIfMissing(existing.error)
    if (existing.error) throw new Error(existing.error.message)
    if (existing.data) return { deduped: true, touchpoint: existing.data }
  }

  let contactId = cleanText(input.contact_id)
  if (contactId && !isUuid(contactId)) throw Object.assign(new Error('contact_id must be a uuid'), { status: 400 })

  if (!contactId) {
    const identities = await loadContactIdentities(supabase)
    const matched = matchContact(identities, input, 'email-or-linkedin')
    if (matched) contactId = matched.id
  }

  const projectId = cleanText(input.project_id)
  if (projectId && !isUuid(projectId)) throw Object.assign(new Error('project_id must be a uuid'), { status: 400 })

  let projectContactId = cleanText(input.project_contact_id)
  if (projectContactId && !isUuid(projectContactId)) {
    throw Object.assign(new Error('project_contact_id must be a uuid'), { status: 400 })
  }

  if (!projectContactId && contactId && projectId) {
    const link = await supabase
      .from('project_contacts')
      .select('id')
      .eq('contact_id', contactId)
      .eq('project_id', projectId)
      .maybeSingle()
    throwIfMissing(link.error)
    if (link.data?.id) projectContactId = link.data.id
  }

  const occurredAt = cleanText(input.occurred_at) || cleanText(input.timestamp) || new Date().toISOString()
  const direction = cleanText(input.direction)
  const row = {
    contact_id: contactId,
    project_id: projectId,
    project_contact_id: projectContactId,
    channel,
    direction: direction === 'inbound' || direction === 'outbound' ? direction : 'outbound',
    subject: cleanText(input.subject),
    body_summary: cleanText(input.body_summary) || cleanText(input.summary),
    full_content: typeof input.full_content === 'string' ? input.full_content : cleanText(input.full_content),
    occurred_at: occurredAt,
    extracted_next_step: cleanText(input.extracted_next_step) || cleanText(input.next_step),
    duration_sec: typeof input.duration_sec === 'number' ? input.duration_sec : null,
    outcome: cleanText(input.outcome),
    recording_url: cleanText(input.recording_url),
    phone_link: cleanText(input.phone_link),
    notes: cleanText(input.notes),
    source,
    external_id: externalId,
    metadata: input.metadata && typeof input.metadata === 'object' ? input.metadata : {},
  }

  const inserted = await supabase.from('touchpoints').insert(row).select('*').single()
  throwIfMissing(inserted.error)
  if (inserted.error) throw new Error(inserted.error.message)

  if (projectContactId) {
    const current = await supabase.from('project_contacts').select('*').eq('id', projectContactId).maybeSingle()
    if (current.data) {
      const patch: Record<string, unknown> = {}
      if (channel === 'phone') {
        patch.called_count = (current.data.called_count || 0) + 1
        patch.last_called_at = occurredAt
        if (current.data.follow_up_status === 'never_spoken_to') patch.follow_up_status = 'needs_follow_up'
      }
      if (channel === 'email') {
        patch.emailed = true
        patch.last_emailed_at = occurredAt
      }
      if (channel === 'linkedin') patch.linkedin_connected = true
      if (channel === 'coffee' || channel === 'meeting') patch.coffee_1on1 = true
      if (channel === 'lunch_and_learn') patch.lunch_and_learn_asked = true
      if (Object.keys(patch).length) {
        await supabase.from('project_contacts').update(patch).eq('id', projectContactId)
      }
    }
  }

  if (contactId) {
    const convType =
      channel === 'phone' ? 'call'
        : channel === 'coffee' || channel === 'lunch_and_learn' ? 'meeting'
          : channel === 'other' ? 'other'
            : channel
    // Best-effort: keep the existing activity dashboard in sync. A duplicate
    // source/external_id or a missing optional column must not fail ingest.
    const conv = await supabase.from('conversations').insert({
      contact_id: contactId,
      type: convType,
      direction: row.direction,
      summary: row.body_summary || row.subject || row.notes || `${channel} touchpoint`,
      next_action: row.extracted_next_step,
      actor: 'Assistant',
      source: source || 'touchpoints',
      external_id: externalId,
      outcome: row.outcome,
      duration_sec: row.duration_sec,
    }).select('id').maybeSingle()
    if (conv.data?.id && inserted.data?.id) {
      await supabase.from('touchpoints').update({ conversation_id: conv.data.id }).eq('id', inserted.data.id)
      inserted.data.conversation_id = conv.data.id
    }
  }

  let ranking: unknown = null
  try {
    ranking = await afterTouchpointIngest(supabase, inserted.data as Record<string, unknown>, input)
  } catch {
    ranking = null
  }

  return { deduped: false, touchpoint: inserted.data, ranking }
}

function inRange(iso: string | null | undefined, from: Date | null, to: Date | null) {
  if (!from && !to) return true
  if (!iso) return false
  const time = new Date(iso).getTime()
  if (from && time < from.getTime()) return false
  if (to && time >= to.getTime()) return false
  return true
}

export async function loadFunnel(supabase: SupabaseClient, from: Date | null, to: Date | null) {
  const convRes = await supabase
    .from('conversations')
    .select('id, type, outcome, created_at, direction')
  if (convRes.error) throw new Error(convRes.error.message)
  const conversations = (convRes.data || []).filter((row) => inRange(row.created_at, from, to))

  let touchpoints: { channel: string; occurred_at: string; outcome: string | null; conversation_id: string | null }[] = []
  const touchRes = await supabase.from('touchpoints').select('channel, occurred_at, outcome, conversation_id')
  if (touchRes.error && !missingRelation(touchRes.error.message)) throw new Error(touchRes.error.message)
  if (!touchRes.error) {
    touchpoints = (touchRes.data || [])
      .filter((row) => inRange(row.occurred_at, from, to))
      .filter((row) => !row.conversation_id)
  }

  const contractsRes = await supabase.from('contracts').select('id, stage, created_at, updated_at')
  if (contractsRes.error) throw new Error(contractsRes.error.message)
  const contracts = contractsRes.data || []

  const callsMade = conversations.filter((row) => row.type === 'call' || row.type === 'voicemail').length
    + touchpoints.filter((row) => row.channel === 'phone').length
  const callsLanded = conversations.filter((row) => row.outcome === 'connected' || row.outcome === 'meeting_booked').length
    + touchpoints.filter((row) => row.channel === 'phone' && (row.outcome === 'connected' || row.outcome === 'meeting_booked')).length
  const emailsLinkedin = conversations.filter((row) => row.type === 'email' || row.type === 'linkedin').length
    + touchpoints.filter((row) => row.channel === 'email' || row.channel === 'linkedin').length
  const meetings = conversations.filter((row) => row.type === 'meeting' || row.type === 'in_person').length
    + touchpoints.filter((row) => row.channel === 'meeting' || row.channel === 'coffee' || row.channel === 'lunch_and_learn').length

  const quotesSent = contracts.filter((row) => {
    if ((row.stage || 0) < 1) return false
    return inRange(row.updated_at || row.created_at, from, to) || (!from && !to)
  }).length
  const contractsSigned = contracts.filter((row) => {
    if ((row.stage || 0) < 4) return false
    return inRange(row.updated_at || row.created_at, from, to) || (!from && !to)
  }).length

  const steps = [
    { key: 'calls_made', label: 'Calls Made', count: callsMade },
    { key: 'calls_landed', label: 'Calls Landed', count: callsLanded },
    { key: 'emails_linkedin', label: 'Emails / LinkedIn Touches', count: emailsLinkedin },
    { key: 'meetings', label: 'Coffees / Lunch & Learns / Meetings', count: meetings },
    { key: 'quotes_sent', label: 'Quotes Sent', count: quotesSent },
    { key: 'contracts_signed', label: 'Contracts Signed', count: contractsSigned },
  ]

  const withRates = steps.map((step, index) => {
    const prev = index === 0 ? null : steps[index - 1].count
    const conversion = prev && prev > 0 ? Math.round((step.count / prev) * 1000) / 10 : null
    return { ...step, conversion_from_previous: conversion }
  })

  return {
    steps: withRates,
    empty: steps.every((step) => step.count === 0),
  }
}

export async function pipelineBucketCounts(supabase: SupabaseClient) {
  const { data, error } = await supabase.from('project_contacts').select('pipeline_bucket')
  throwIfMissing(error)
  if (error) throw new Error(error.message)
  const counts: Record<string, number> = {
    new_leads: 0,
    internal_referrals: 0,
    quarterly_check_ins: 0,
    nurture_drip: 0,
  }
  for (const row of data || []) {
    const key = String(row.pipeline_bucket || 'new_leads')
    counts[key] = (counts[key] || 0) + 1
  }
  return counts
}
