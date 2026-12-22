import { addDays, businessToday } from '@/lib/sales'
import type { ProjectStage } from '@/lib/projects'

export const SIGNAL_TYPES = [
  'quote_requested',
  'waiting_on_info',
  'travelling_crew_confirmed',
  'trades_acquiring',
  'housing_need_confirmed',
  'meeting_held',
  'presentation_held',
  'not_interested',
] as const
export type SignalType = (typeof SIGNAL_TYPES)[number]

export const SIGNAL_LABELS: Record<SignalType, string> = {
  quote_requested: 'Quote requested',
  waiting_on_info: 'Waiting on their info',
  travelling_crew_confirmed: 'Travelling crew confirmed',
  trades_acquiring: 'Trades acquiring',
  housing_need_confirmed: 'Housing need confirmed',
  meeting_held: 'Meeting held',
  presentation_held: 'Presentation held',
  not_interested: 'Not interested',
}

export const STRIKE_ZONES = ['strike', 'pre_strike', 'later'] as const
export type StrikeZone = (typeof STRIKE_ZONES)[number]
export const STRIKE_ZONE_LABELS: Record<StrikeZone, string> = {
  strike: 'Strike zone',
  pre_strike: 'Pre-strike zone',
  later: 'Later',
}

export const CREW_TRAVEL = ['travelling', 'local', 'mixed', 'unknown'] as const
export type CrewTravel = (typeof CREW_TRAVEL)[number]
export const CREW_TRAVEL_LABELS: Record<CrewTravel, string> = {
  travelling: 'Travelling / out-of-region',
  local: 'Local crew',
  mixed: 'Mixed crews',
  unknown: 'Crew travel unknown',
}

export const DRAFT_STATUSES = ['draft', 'approved', 'dismissed'] as const
export type DraftStatus = (typeof DRAFT_STATUSES)[number]

export const CALENDAR_EVENT_TYPES = ['meeting', 'presentation', 'lunch_and_learn', 'visit', 'other'] as const
export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number]

export const RANKING_MIGRATION_HINT =
  'Run supabase/migrations/026_signal_ranking.sql in the Supabase SQL editor, then reload.'

export interface ScoreSet {
  tier: number
  fit_score: number
  urgency_score: number
  pain_score: number
  likelihood_score: number
}

export interface RankedProjectFields {
  stage: ProjectStage | string
  tier: number
  fit_score: number
  urgency_score: number
  pain_score: number
  likelihood_score: number
  total_score?: number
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
  why_crews_needed?: string | null
  notes?: string | null
  city_region?: string | null
  housing_need?: string | null
}

const SIGNAL_DELTAS: Record<SignalType, Partial<ScoreSet> & { tierShift?: number }> = {
  quote_requested: { fit_score: 1, urgency_score: 1, pain_score: 1, likelihood_score: 1, tierShift: -1 },
  waiting_on_info: { urgency_score: 1 },
  travelling_crew_confirmed: { fit_score: 1, urgency_score: 1, pain_score: 1, likelihood_score: 1, tierShift: -1 },
  trades_acquiring: { fit_score: 1, urgency_score: 2, pain_score: 1, likelihood_score: 1, tierShift: -1 },
  housing_need_confirmed: { fit_score: 1, urgency_score: 1, pain_score: 1, likelihood_score: 1, tierShift: -1 },
  meeting_held: { fit_score: 1, likelihood_score: 1, tierShift: -1 },
  presentation_held: { fit_score: 1, pain_score: 1, likelihood_score: 1, tierShift: -1 },
  not_interested: { fit_score: -2, urgency_score: -2, pain_score: -1, likelihood_score: -2, tierShift: 2 },
}

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 3
  return Math.min(5, Math.max(1, Math.round(value)))
}

export function totalFromScores(scores: Pick<ScoreSet, 'fit_score' | 'urgency_score' | 'pain_score' | 'likelihood_score'>): number {
  return scores.fit_score + scores.urgency_score + scores.pain_score + scores.likelihood_score
}

export function tierFromTotal(total: number): number {
  if (total >= 18) return 1
  if (total >= 15) return 2
  if (total >= 12) return 3
  if (total >= 9) return 4
  return 5
}

export function applySignalToScores(current: ScoreSet, signal: SignalType): ScoreSet {
  const delta = SIGNAL_DELTAS[signal]
  const next: ScoreSet = {
    fit_score: clampScore(current.fit_score + (delta.fit_score || 0)),
    urgency_score: clampScore(current.urgency_score + (delta.urgency_score || 0)),
    pain_score: clampScore(current.pain_score + (delta.pain_score || 0)),
    likelihood_score: clampScore(current.likelihood_score + (delta.likelihood_score || 0)),
    tier: current.tier,
  }
  const fromTotal = tierFromTotal(totalFromScores(next))
  const shifted = clampScore(current.tier + (delta.tierShift || 0))
  next.tier = signal === 'not_interested'
    ? Math.max(fromTotal, shifted)
    : Math.min(fromTotal, shifted)
  return next
}

export function currentSignalScores(project: RankedProjectFields): ScoreSet {
  return {
    tier: project.signal_tier || project.tier || 3,
    fit_score: project.signal_fit_score || project.fit_score || 3,
    urgency_score: project.signal_urgency_score || project.urgency_score || 3,
    pain_score: project.signal_pain_score || project.pain_score || 3,
    likelihood_score: project.signal_likelihood_score || project.likelihood_score || 3,
  }
}

export function strikeZoneFor(
  stage: string,
  tradesStillAcquiring?: boolean | null,
  override?: string | null,
): StrikeZone {
  if (override === 'strike' || override === 'pre_strike' || override === 'later') return override
  if (stage === 'planning' || stage === 'tendering') return 'pre_strike'
  if (stage === 'pre_award' || stage === 'trades_acquiring' || stage === 'mobilizing' || stage === 'awarded') {
    return 'strike'
  }
  if (stage === 'under_construction') return tradesStillAcquiring ? 'strike' : 'later'
  return 'later'
}

export function inferCrewTravel(project: RankedProjectFields): CrewTravel {
  if (project.crew_travel === 'travelling' || project.crew_travel === 'local' || project.crew_travel === 'mixed') {
    return project.crew_travel
  }
  const hay = `${project.why_crews_needed || ''} ${project.notes || ''} ${project.city_region || ''}`.toLowerCase()
  if (/travel|out-of-region|out of region|rotat|fly-in|fly in|remote|from the lower mainland|from alberta/.test(hay)) {
    return 'travelling'
  }
  return 'unknown'
}

export function strikeZoneRank(zone: StrikeZone): number {
  if (zone === 'strike') return 0
  if (zone === 'pre_strike') return 1
  return 2
}

export function crewTravelRank(travel: CrewTravel): number {
  if (travel === 'travelling') return 0
  if (travel === 'mixed') return 1
  if (travel === 'unknown') return 2
  return 3
}

export function rankingReasonFor(input: {
  signal: SignalType
  personName?: string | null
  companyName?: string | null
  projectName?: string | null
  extra?: string | null
}): string {
  const who = [input.personName, input.companyName ? `at ${input.companyName}` : null].filter(Boolean).join(' ')
  const project = input.projectName || 'this project'
  const templates: Record<SignalType, string> = {
    quote_requested: `${who || 'A contact'} asked for a ${project} quote.`,
    waiting_on_info: `${who || 'A contact'} still owes info on ${project}.`,
    travelling_crew_confirmed: `${who || 'A contact'} confirmed a travelling crew for ${project}.`,
    trades_acquiring: `${who || 'A contact'} said trades are still acquiring on ${project}.`,
    housing_need_confirmed: `${who || 'A contact'} confirmed a housing need on ${project}.`,
    meeting_held: `${who || 'A contact'} held a meeting on ${project}.`,
    presentation_held: `${who || 'A contact'} sat through a presentation on ${project}.`,
    not_interested: `${who || 'A contact'} is not interested in ${project}.`,
  }
  const base = templates[input.signal].replace(/\s+/g, ' ').trim()
  return input.extra ? `${base} ${input.extra}`.trim() : base
}

export function signalFromOutcome(outcome: string | null | undefined): SignalType | null {
  if (outcome === 'quote_requested') return 'quote_requested'
  if (outcome === 'not_interested') return 'not_interested'
  if (outcome === 'meeting_booked') return 'meeting_held'
  if (outcome === 'follow_up') return 'waiting_on_info'
  return null
}

export function signalFromChannel(channel: string | null | undefined): SignalType | null {
  if (channel === 'meeting' || channel === 'coffee') return 'meeting_held'
  if (channel === 'lunch_and_learn') return 'presentation_held'
  return null
}

export function inferSignalsFromText(text: string | null | undefined): SignalType[] {
  const hay = (text || '').toLowerCase()
  if (!hay) return []
  const found: SignalType[] = []
  if (/quote|pricing|proposal/.test(hay)) found.push('quote_requested')
  if (/wait(ing)? on|send (me |us )?(the )?info|need(s)? (their|your) info/.test(hay)) found.push('waiting_on_info')
  if (/travel(ling)? crew|out[- ]of[- ]region|coming in from|rotat/.test(hay)) found.push('travelling_crew_confirmed')
  if (/trades? (are |still )?acquir|lining up trades|hiring trades/.test(hay)) found.push('trades_acquiring')
  if (/housing need|need(s)? housing|crew housing|somewhere to stay/.test(hay)) found.push('housing_need_confirmed')
  if (/present(ation)?|lunch and learn|lunch & learn/.test(hay)) found.push('presentation_held')
  else if (/\bmet\b|meeting|coffee/.test(hay)) found.push('meeting_held')
  if (/not interested|no need|we're good|we are good/.test(hay)) found.push('not_interested')
  return Array.from(new Set(found))
}

export function isWarmConversation(input: {
  outcome?: string | null
  followUpStatus?: string | null
  text?: string | null
}): boolean {
  if (input.outcome === 'connected' || input.outcome === 'meeting_booked' || input.outcome === 'quote_requested' || input.outcome === 'follow_up') {
    return true
  }
  if (input.followUpStatus === 'warm_active' || input.followUpStatus === 'needs_follow_up') return true
  const hay = (input.text || '').toLowerCase()
  return /interested|sounds good|send (me |us )?(a )?quote|come by|stop by|visit|presentation/.test(hay)
}

export function firstName(name: string | null | undefined): string {
  const value = (name || '').trim()
  if (!value) return 'there'
  return value.split(/\s+/)[0]
}

export function draftFollowUpEmail(input: {
  personName?: string | null
  projectName?: string | null
  companyName?: string | null
  city?: string | null
  warm: boolean
  summary?: string | null
}): { subject: string; body: string; offer_visit: boolean } {
  const name = firstName(input.personName)
  const project = input.projectName || 'your project'
  const place = input.city || 'the area'
  if (input.warm) {
    return {
      subject: `Crew housing for ${project}`,
      offer_visit: true,
      body: [
        `Hi ${name},`,
        '',
        `Good speaking with you. We'll be in ${place} over the next few days and happy to stop by for a short visit or presentation on crew housing for ${project}.`,
        '',
        'Let me know a time that works.',
      ].join('\n'),
    }
  }
  const hook = input.summary ? ` ${input.summary.replace(/\s+/g, ' ').trim()}` : ''
  return {
    subject: `Following up on ${project}`,
    offer_visit: false,
    body: [
      `Hi ${name},`,
      '',
      `Thanks for the time today.${hook ? ` ${hook}` : ''} I'll follow up on crew housing for ${project}.`,
    ].join('\n'),
  }
}

export function draftDates(warm: boolean, today = businessToday()): { suggested_send_date: string; next_follow_up_date: string } {
  return {
    suggested_send_date: addDays(today, warm ? 1 : 2),
    next_follow_up_date: addDays(today, warm ? 3 : 5),
  }
}

export function decorateProject<T extends RankedProjectFields>(project: T): T & {
  strike_zone: StrikeZone
  crew_travel_inferred: CrewTravel
  signal_total_score: number | null
} {
  const strike_zone = strikeZoneFor(String(project.stage), project.trades_still_acquiring, project.strike_zone_override)
  const crew_travel_inferred = inferCrewTravel(project)
  const signal_total_score = project.signal_fit_score != null
    ? (project.signal_fit_score || 0) + (project.signal_urgency_score || 0) + (project.signal_pain_score || 0) + (project.signal_likelihood_score || 0)
    : null
  return { ...project, strike_zone, crew_travel_inferred, signal_total_score }
}
