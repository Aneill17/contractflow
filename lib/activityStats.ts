import { CALL_OUTCOMES, type CallOutcome } from '@/lib/sales'
import { periodLabel, recentPeriods, vancouverDate, type Granularity } from '@/lib/periods'

export interface ActivityRow {
  id: string
  created_at: string
  type: string
  direction: string
  outcome: string | null
  summary: string
  duration_sec: number | null
  contact_id: string | null
  contact_name: string | null
  company: string | null
  project_name: string | null
}

export interface ActivityStats {
  calls: number
  connected: number
  voicemails: number
  no_answer: number
  meetings_booked: number
  quotes_requested: number
  emails_sent: number
  linkedin_messages: number
  replies: number
  connect_rate: number | null
}

const TALKED = new Set<CallOutcome>(['connected', 'meeting_booked', 'quote_requested'])

export function emptyStats(): ActivityStats {
  return {
    calls: 0,
    connected: 0,
    voicemails: 0,
    no_answer: 0,
    meetings_booked: 0,
    quotes_requested: 0,
    emails_sent: 0,
    linkedin_messages: 0,
    replies: 0,
    connect_rate: null,
  }
}

export function isCallOutcome(value: string | null | undefined): value is CallOutcome {
  return !!value && (CALL_OUTCOMES as readonly string[]).includes(value)
}

export function summarize(rows: ActivityRow[]): ActivityStats {
  const stats = emptyStats()
  let talked = 0
  for (const row of rows) {
    if (row.direction === 'inbound') stats.replies += 1
    if (row.type === 'email' && row.direction !== 'inbound') stats.emails_sent += 1
    if (row.type === 'linkedin' && row.direction !== 'inbound') stats.linkedin_messages += 1
    if (row.type === 'call') stats.calls += 1
    if (row.type === 'voicemail' || row.outcome === 'voicemail') stats.voicemails += 1
    if (row.outcome === 'no_answer') stats.no_answer += 1
    if (row.outcome === 'connected') stats.connected += 1
    if (row.outcome === 'meeting_booked') stats.meetings_booked += 1
    if (row.outcome === 'quote_requested') stats.quotes_requested += 1
    if (row.type === 'call' && isCallOutcome(row.outcome) && TALKED.has(row.outcome)) talked += 1
  }
  stats.connect_rate = stats.calls > 0 ? talked / stats.calls : null
  return stats
}

export function trendFor(
  rows: ActivityRow[],
  anchor: string,
  granularity: Granularity,
): { label: string; from: string; to: string; calls: number; connected: number }[] {
  return recentPeriods(anchor, granularity, 8).map((period) => {
    const inPeriod = rows.filter((row) => {
      const day = vancouverDate(row.created_at)
      return day >= period.from && day <= period.to
    })
    const stats = summarize(inPeriod)
    return {
      label: periodLabel(period.from, granularity),
      from: period.from,
      to: period.to,
      calls: stats.calls,
      connected: stats.connected + stats.meetings_booked + stats.quotes_requested,
    }
  })
}
