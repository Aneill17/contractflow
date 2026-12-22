export const PROJECT_STAGES = [
  'planning',
  'tendering',
  'pre_award',
  'awarded',
  'mobilizing',
  'trades_acquiring',
  'under_construction',
] as const
export type ProjectStage = (typeof PROJECT_STAGES)[number]

export const PROJECT_STAGE_LABELS: Record<ProjectStage, string> = {
  planning: 'Planning',
  tendering: 'Tendering',
  pre_award: 'Pre-Award',
  awarded: 'Awarded',
  mobilizing: 'Mobilizing',
  trades_acquiring: 'Trades Acquiring',
  under_construction: 'Under Construction',
}

export const HOUSING_NEEDS = ['High', 'Medium'] as const
export type HousingNeed = (typeof HOUSING_NEEDS)[number]

export const COMPANY_SIDES = ['owner', 'gc', 'sub_trade'] as const
export type CompanySide = (typeof COMPANY_SIDES)[number]

export const COMPANY_SIDE_LABELS: Record<CompanySide, string> = {
  owner: 'Owner',
  gc: 'Primary GC',
  sub_trade: 'Sub-trade',
}

export const LUNCH_AND_LEARN_STATUSES = ['not_asked', 'requested', 'booked', 'done'] as const
export type LunchAndLearnStatus = (typeof LUNCH_AND_LEARN_STATUSES)[number]
export const LUNCH_AND_LEARN_LABELS: Record<LunchAndLearnStatus, string> = {
  not_asked: 'Not Asked',
  requested: 'Requested',
  booked: 'Booked',
  done: 'Done',
}

export const PRESENTATION_STATUSES = ['not_started', 'scheduled', 'done'] as const
export type PresentationStatus = (typeof PRESENTATION_STATUSES)[number]
export const PRESENTATION_LABELS: Record<PresentationStatus, string> = {
  not_started: 'Not Started',
  scheduled: 'Scheduled',
  done: 'Done',
}

export const QUOTE_STATUSES = ['none', 'requested', 'sent'] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]
export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  none: 'None',
  requested: 'Requested',
  sent: 'Sent',
}

export const COMPANY_CONTRACT_STATUSES = ['none', 'active'] as const
export type CompanyContractStatus = (typeof COMPANY_CONTRACT_STATUSES)[number]
export const COMPANY_CONTRACT_LABELS: Record<CompanyContractStatus, string> = {
  none: 'None',
  active: 'Active',
}

export const RELEVANCE_LEVELS = ['highly_relevant', 'medium', 'not_relevant'] as const
export type RelevanceLevel = (typeof RELEVANCE_LEVELS)[number]
export const RELEVANCE_LABELS: Record<RelevanceLevel, string> = {
  highly_relevant: 'Highly Relevant',
  medium: 'Medium',
  not_relevant: 'Not Relevant',
}

export const FOLLOW_UP_STATUSES = [
  'never_spoken_to',
  'needs_follow_up',
  'warm_active',
  'referred',
  'quarterly_check_in',
  'nurture',
] as const
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number]
export const FOLLOW_UP_LABELS: Record<FollowUpStatus, string> = {
  never_spoken_to: 'Never Spoken To',
  needs_follow_up: 'Needs Follow-Up',
  warm_active: 'Warm / Active',
  referred: 'Referred',
  quarterly_check_in: 'Quarterly Check-In',
  nurture: 'Nurture',
}

export const PIPELINE_BUCKETS = [
  'new_leads',
  'internal_referrals',
  'quarterly_check_ins',
  'nurture_drip',
] as const
export type PipelineBucket = (typeof PIPELINE_BUCKETS)[number]
export const PIPELINE_BUCKET_LABELS: Record<PipelineBucket, string> = {
  new_leads: 'New Leads',
  internal_referrals: 'Internal Referrals / Better Leads',
  quarterly_check_ins: 'Quarterly / 6-Month Check-Ins',
  nurture_drip: 'Nurture / Drip',
}

export const TOUCHPOINT_CHANNELS = [
  'email',
  'phone',
  'text',
  'linkedin',
  'meeting',
  'coffee',
  'lunch_and_learn',
  'other',
] as const
export type TouchpointChannel = (typeof TOUCHPOINT_CHANNELS)[number]

export const MIGRATION_HINT =
  'Run supabase/migrations/025_project_crm.sql and 026_signal_ranking.sql in the Supabase SQL editor, then reload.'

export interface ProjectRecord {
  id: string
  external_id: string | null
  name: string
  province: 'BC' | 'AB' | null
  city_region: string | null
  sector: string | null
  est_value: string | null
  stage: ProjectStage
  start_completion_window: string | null
  owner_proponent: string | null
  primary_gcs: string | null
  known_subtrades: string | null
  housing_need: HousingNeed | null
  why_crews_needed: string | null
  source_url: string | null
  tier: number
  fit_score: number
  urgency_score: number
  pain_score: number
  likelihood_score: number
  total_score: number
  notes: string | null
  latest_update: string | null
  ranking_reason?: string | null
  ranking_updated_at?: string | null
  signal_tier?: number | null
  signal_fit_score?: number | null
  signal_urgency_score?: number | null
  signal_pain_score?: number | null
  signal_likelihood_score?: number | null
  manual_override?: boolean | null
  manual_tier?: number | null
  manual_fit_score?: number | null
  manual_urgency_score?: number | null
  manual_pain_score?: number | null
  manual_likelihood_score?: number | null
  manual_override_at?: string | null
  manual_override_note?: string | null
  outreach_start_date?: string | null
  crew_arrival_date?: string | null
  crew_travel?: string | null
  trades_still_acquiring?: boolean | null
  strike_zone_override?: string | null
  strike_zone?: 'strike' | 'pre_strike' | 'later'
  crew_travel_inferred?: 'travelling' | 'local' | 'mixed' | 'unknown'
  signal_total_score?: number | null
  created_at: string
  updated_at: string
}

export interface ProjectCompanyRecord {
  id: string
  project_id: string
  name: string
  side: CompanySide
  lunch_and_learn_status: LunchAndLearnStatus
  presentation_status: PresentationStatus
  quote_status: QuoteStatus
  contract_status: CompanyContractStatus
  quote_contract_id: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface ProjectContactRecord {
  id: string
  project_id: string
  project_company_id: string
  contact_id: string
  relevance: RelevanceLevel
  follow_up_status: FollowUpStatus
  pipeline_bucket: PipelineBucket
  called_count: number
  last_called_at: string | null
  emailed: boolean
  last_emailed_at: string | null
  linkedin_connected: boolean
  coffee_1on1: boolean
  lunch_and_learn_asked: boolean
  warm_path_note: string | null
  referred_by_contact_id: string | null
  referral_discount_note: string | null
  created_at: string
  updated_at: string
}

export function inList<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value)
}

export function missingRelation(message: string): boolean {
  return /schema cache|does not exist|Could not find the table/i.test(message)
}

export function scoreValue(value: unknown, fallback = 3): number | null {
  if (value === null || value === undefined || value === '') return fallback
  const num = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(num) || num < 1 || num > 5) return null
  return num
}

export function normalizeCompanyName(value: string | null | undefined): string {
  return (value || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

export function companiesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeCompanyName(a)
  const right = normalizeCompanyName(b)
  if (!left || !right) return false
  return left === right || left.includes(right) || right.includes(left)
}

export function stageFromLabel(value: unknown): ProjectStage | null {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (inList(PROJECT_STAGES, raw)) return raw
  const mapped: Record<string, ProjectStage> = {
    planning: 'planning',
    tendering: 'tendering',
    'pre-award': 'pre_award',
    pre_award: 'pre_award',
    awarded: 'awarded',
    mobilizing: 'mobilizing',
    'trades acquiring': 'trades_acquiring',
    trades_acquiring: 'trades_acquiring',
    'under construction': 'under_construction',
    under_construction: 'under_construction',
  }
  return mapped[raw.toLowerCase()] || null
}

export function sideFromLabel(value: unknown): CompanySide | null {
  if (typeof value !== 'string') return null
  const raw = value.trim().toLowerCase()
  if (inList(COMPANY_SIDES, raw)) return raw
  if (raw.startsWith('owner')) return 'owner'
  if (raw.startsWith('gc') || raw.includes('construction manager') || raw.includes('primary gc')) return 'gc'
  if (raw.startsWith('sub')) return 'sub_trade'
  return null
}

export function followUpFilterMatch(
  status: FollowUpStatus,
  relevance: RelevanceLevel,
  filter: string,
): boolean {
  if (!filter || filter === 'all') return true
  if (filter === 'needs_follow_up') return status === 'needs_follow_up'
  if (filter === 'never_spoken_to') return status === 'never_spoken_to'
  if (filter === 'highly_relevant') return relevance === 'highly_relevant'
  if (filter === 'warm_active') return status === 'warm_active'
  return true
}
