import { firstName } from '@/lib/ranking'
import { CALL_OUTCOMES, type CallOutcome } from '@/lib/sales'

export const OUTREACH_MIGRATION_HINT =
  'Run supabase/migrations/026_signal_ranking.sql, then supabase/migrations/027_linkedin_outreach.sql, in the Supabase SQL editor, then reload.'

export const CALL_DID_NOT_TAKE_PLACE: readonly CallOutcome[] = ['no_answer', 'voicemail']

export function isCallOutcome(value: string | null | undefined): value is CallOutcome {
  return !!value && (CALL_OUTCOMES as readonly string[]).includes(value)
}

export function callTookPlace(outcome: string | null | undefined): boolean {
  if (!outcome || !isCallOutcome(outcome)) return false
  return !CALL_DID_NOT_TAKE_PLACE.includes(outcome)
}

export function callOutcomeLabel(outcome: string | null | undefined): string {
  if (outcome === 'no_answer') return 'Call did not take place · No answer'
  if (outcome === 'voicemail') return 'Call did not take place · Voicemail'
  if (outcome && isCallOutcome(outcome)) return 'Call took place'
  return 'Call outcome not logged'
}

export function linkedInSearchHref(name: string | null | undefined, company: string | null | undefined): string {
  const keywords = [name, company].filter(Boolean).join(' ').trim() || 'LinkedIn'
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keywords)}`
}

export function draftLinkedInMessage(input: {
  personName?: string | null
  projectName?: string | null
  companyName?: string | null
}): string {
  const name = firstName(input.personName)
  const project = input.projectName || 'your project'
  return [
    `Hi ${name},`,
    '',
    `Touching base about ${project}. Elias Range works with others in the region on hospital and infrastructure projects across BC and Alberta. There may be alignment, or you could share this internally if useful.`,
  ].join('\n')
}
