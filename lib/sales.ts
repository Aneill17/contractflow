export const PROVINCES = ['BC', 'AB'] as const
export type Province = (typeof PROVINCES)[number]

export const PROJECT_STATUSES = [
  'tendering',
  'awarded',
  'preconstruction',
  'underway',
  'pipeline',
] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const CALL_OUTCOMES = [
  'no_answer',
  'voicemail',
  'connected',
  'meeting_booked',
  'not_interested',
  'wrong_contact',
  'follow_up',
  'quote_requested',
] as const
export type CallOutcome = (typeof CALL_OUTCOMES)[number]

export const LINKEDIN_STATUSES = [
  'not_connected',
  'requested',
  'connected',
  'messaged',
  'replied',
] as const
export type LinkedInStatus = (typeof LINKEDIN_STATUSES)[number]

export const CONVERSATION_TYPES = [
  'call',
  'text',
  'email',
  'meeting',
  'in_person',
  'voicemail',
  'other',
  'linkedin',
] as const
export type ConversationType = (typeof CONVERSATION_TYPES)[number]

export const CONTACT_STATUSES = ['prospect', 'quoted', 'active', 'inactive'] as const
export type ContactStatus = (typeof CONTACT_STATUSES)[number]

export const CONTACT_SOURCES = ['direct', 'referral', 'event', 'cold'] as const
export type ContactSource = (typeof CONTACT_SOURCES)[number]

export const OUTCOME_LABELS: Record<CallOutcome, string> = {
  no_answer: 'No answer',
  voicemail: 'Voicemail',
  connected: 'Connected',
  meeting_booked: 'Meeting booked',
  not_interested: 'Not interested',
  wrong_contact: 'Wrong contact',
  follow_up: 'Follow up',
  quote_requested: 'Quote requested',
}

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  tendering: 'Tendering',
  awarded: 'Awarded',
  preconstruction: 'Preconstruction',
  underway: 'Underway',
  pipeline: 'Pipeline',
}

export const LINKEDIN_STATUS_LABELS: Record<LinkedInStatus, string> = {
  not_connected: 'Not connected',
  requested: 'Requested',
  connected: 'Connected',
  messaged: 'Messaged',
  replied: 'Replied',
}

export const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  prospect: 'Prospect',
  quoted: 'Quoted',
  active: 'Active',
  inactive: 'Inactive',
}

/** Defaults applied by one-tap outcome logging on Today. */
export const OUTCOME_FOLLOW_UP: Record<CallOutcome, { next_step: string | null; days: number | null; summary: string }> = {
  no_answer: { next_step: 'Call again', days: 1, summary: 'No answer' },
  voicemail: { next_step: 'Follow up after voicemail', days: 1, summary: 'Left a voicemail' },
  connected: { next_step: 'Follow up on the conversation', days: 3, summary: 'Connected' },
  meeting_booked: { next_step: 'Prepare for the meeting', days: 7, summary: 'Meeting booked' },
  not_interested: { next_step: null, days: null, summary: 'Not interested' },
  wrong_contact: { next_step: 'Find the right contact', days: 1, summary: 'Wrong contact' },
  follow_up: { next_step: 'Follow up', days: 3, summary: 'Follow up requested' },
  quote_requested: { next_step: 'Send quote', days: 1, summary: 'Quote requested' },
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

export function businessToday(timeZone = 'America/Vancouver'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(year, month - 1, day))
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(year, month - 1, day))
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
}

export function cleanText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text.length ? text : null
}

export function normalizeEmail(value: unknown): string | null {
  const text = cleanText(value)
  return text ? text.toLowerCase() : null
}

export function normalizeLinkedIn(value: unknown): string | null {
  const raw = cleanText(value)
  if (!raw) return null
  try {
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    const url = new URL(withProto)
    const host = url.hostname.replace(/^www\./i, '').toLowerCase()
    const path = url.pathname.replace(/\/+$/, '').toLowerCase()
    return `${host}${path}`
  } catch {
    return raw.toLowerCase().replace(/\/+$/, '')
  }
}

export function externalHref(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`
}

export function telHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '')
  return `tel:${cleaned || phone}`
}

function inList<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value)
}

function readPresent(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/**
 * Sales columns on contacts. Only keys present on `body` are returned,
 * so a partial update does not wipe fields the caller left out.
 * Empty string and null clear a field.
 */
export function salesPatchFromBody(body: Record<string, unknown>): { patch: Record<string, unknown>; error?: string } {
  const patch: Record<string, unknown> = {}

  const textKeys = [
    'linkedin_url',
    'project_name',
    'project_location',
    'suggested_opener',
    'voicemail_script',
    'next_step',
    'source_url',
  ] as const
  for (const key of textKeys) {
    if (!readPresent(body, key)) continue
    patch[key] = cleanText(body[key])
  }

  if (readPresent(body, 'province')) {
    const value = cleanText(body.province)
    if (value && !inList(PROVINCES, value)) return { patch: {}, error: 'province must be BC or AB' }
    patch.province = value
  }

  if (readPresent(body, 'project_status')) {
    const value = cleanText(body.project_status)
    if (value && !inList(PROJECT_STATUSES, value)) {
      return { patch: {}, error: `project_status must be one of: ${PROJECT_STATUSES.join(', ')}` }
    }
    patch.project_status = value
  }

  if (readPresent(body, 'outcome')) {
    const value = cleanText(body.outcome)
    if (value && !inList(CALL_OUTCOMES, value)) {
      return { patch: {}, error: `outcome must be one of: ${CALL_OUTCOMES.join(', ')}` }
    }
    patch.outcome = value
  }

  if (readPresent(body, 'linkedin_status')) {
    const value = cleanText(body.linkedin_status)
    if (value && !inList(LINKEDIN_STATUSES, value)) {
      return { patch: {}, error: `linkedin_status must be one of: ${LINKEDIN_STATUSES.join(', ')}` }
    }
    patch.linkedin_status = value
  }

  for (const key of ['project_est_start', 'call_date', 'next_step_date'] as const) {
    if (!readPresent(body, key)) continue
    const value = cleanText(body[key])
    if (value && !isIsoDate(value)) return { patch: {}, error: `${key} must be YYYY-MM-DD` }
    patch[key] = value
  }

  if (readPresent(body, 'priority')) {
    const raw = body.priority
    if (raw === null || raw === undefined || raw === '') {
      patch.priority = null
    } else {
      const num = typeof raw === 'number' ? raw : Number(String(raw).trim())
      if (!Number.isInteger(num) || num < 1 || num > 4) {
        return { patch: {}, error: 'priority must be an integer from 1 to 4' }
      }
      patch.priority = num
    }
  }

  return { patch }
}

export function coreContactPatchFromBody(body: Record<string, unknown>): { patch: Record<string, unknown>; error?: string } {
  const patch: Record<string, unknown> = {}

  if (readPresent(body, 'name')) {
    const name = cleanText(body.name)
    if (!name) return { patch: {}, error: 'Name is required' }
    patch.name = name
  }
  for (const key of ['company', 'role', 'phone', 'referred_by', 'notes'] as const) {
    if (!readPresent(body, key)) continue
    patch[key] = cleanText(body[key])
  }
  if (readPresent(body, 'email')) {
    patch.email = normalizeEmail(body.email)
  }
  if (readPresent(body, 'source')) {
    const value = cleanText(body.source)
    if (value && !inList(CONTACT_SOURCES, value)) {
      return { patch: {}, error: `source must be one of: ${CONTACT_SOURCES.join(', ')}` }
    }
    if (value) patch.source = value
  }
  if (readPresent(body, 'status')) {
    const value = cleanText(body.status)
    if (value && !inList(CONTACT_STATUSES, value)) {
      return { patch: {}, error: `status must be one of: ${CONTACT_STATUSES.join(', ')}` }
    }
    if (value) patch.status = value
  }
  if (readPresent(body, 'quoted')) {
    patch.quoted = body.quoted === true || body.quoted === 'true'
  }
  if (readPresent(body, 'contract_id')) {
    const value = cleanText(body.contract_id)
    if (value && !isUuid(value)) return { patch: {}, error: 'contract_id must be a uuid' }
    patch.contract_id = value
  }
  for (const key of ['relationship_start_date'] as const) {
    if (!readPresent(body, key)) continue
    const value = cleanText(body[key])
    if (value && !isIsoDate(value)) return { patch: {}, error: `${key} must be YYYY-MM-DD` }
    patch[key] = value
  }
  for (const key of ['first_meeting_location', 'first_meeting_event', 'first_meeting_context'] as const) {
    if (!readPresent(body, key)) continue
    patch[key] = cleanText(body[key])
  }

  return { patch }
}

export function contactWriteFromBody(
  body: Record<string, unknown>,
  opts: { requireName: boolean },
): { patch: Record<string, unknown>; error?: string } {
  const core = coreContactPatchFromBody(body)
  if (core.error) return core
  const sales = salesPatchFromBody(body)
  if (sales.error) return sales
  const patch = { ...core.patch, ...sales.patch }
  if (opts.requireName && !patch.name) return { patch: {}, error: 'Name is required' }
  return { patch }
}
