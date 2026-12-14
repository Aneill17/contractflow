import type { CallOutcome } from '@/lib/sales'

export const RECORDING_BUCKET = 'call-recordings'

export interface CallAnalysis {
  summary: string
  outcome_guess: CallOutcome | null
  points_covered: string[]
  points_missed: string[]
  objections: { label: string; handled: string; suggestion: string }[]
  learned: { crew_size: string; dates: string; decision_makers: string }
  coaching_note: string
  follow_up_email: { subject: string; body: string; sent?: boolean }
  discovery_questions: string[]
  next_step: string
  next_step_date: string | null
}
