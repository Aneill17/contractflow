import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { businessToday, isIsoDate } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

function countBy(rows: Record<string, unknown>[], key: string): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const row of rows) {
    const value = row[key]
    const label = typeof value === 'string' && value ? value : 'unset'
    counts[label] = (counts[label] || 0) + 1
  }
  return counts
}

/**
 * GET /api/targets?date=YYYY-MM-DD
 * Targets are contacts whose call_date is that day, ordered by priority (1 first).
 * Also returns follow-ups due on or before that day, and pipeline counts.
 * Date defaults to today in America/Vancouver (BC).
 */
export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const date = req.nextUrl.searchParams.get('date') || businessToday()
  if (!isIsoDate(date)) {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 })
  }

  const supabase = createServerClient()

  const targetsRes = await supabase.from('contacts').select('*').eq('call_date', date)
  if (targetsRes.error) {
    return NextResponse.json({ error: targetsRes.error.message }, { status: 500 })
  }

  const targets = [...(targetsRes.data || [])].sort((a, b) => {
    const ap = a.priority ?? 99
    const bp = b.priority ?? 99
    if (ap !== bp) return ap - bp
    return String(a.name || '').localeCompare(String(b.name || ''))
  })

  const targetIds = new Set(targets.map((row) => row.id))

  const followRes = await supabase
    .from('contacts')
    .select('*')
    .not('next_step_date', 'is', null)
    .lte('next_step_date', date)
    .neq('status', 'inactive')
    .order('next_step_date', { ascending: true })

  if (followRes.error) {
    return NextResponse.json({ error: followRes.error.message }, { status: 500 })
  }

  const followUps = (followRes.data || [])
    .filter((row) => !targetIds.has(row.id))
    .map((row) => ({
      ...row,
      follow_up_date: row.next_step_date,
      follow_up_reason: row.next_step || 'Next step',
    }))

  const convRes = await supabase
    .from('conversations')
    .select('id, contact_id, follow_up_date, summary, next_action, contacts(*)')
    .not('follow_up_date', 'is', null)
    .lte('follow_up_date', date)
    .order('follow_up_date', { ascending: true })

  if (!convRes.error && convRes.data) {
    const seen = new Set(followUps.map((row) => row.id))
    for (const row of convRes.data) {
      const embedded = Array.isArray(row.contacts) ? row.contacts[0] : row.contacts
      const contact = embedded as Record<string, unknown> | null
      if (!contact || typeof contact.id !== 'string') continue
      if (targetIds.has(contact.id) || seen.has(contact.id)) continue
      if (contact.status === 'inactive') continue
      seen.add(contact.id)
      followUps.push({
        ...contact,
        follow_up_date: row.follow_up_date,
        follow_up_reason: row.next_action || row.summary || 'Conversation follow-up',
      })
    }
    followUps.sort((a, b) => String(a.follow_up_date || '').localeCompare(String(b.follow_up_date || '')))
  }

  const summaryRes = await supabase.from('contacts').select('status, outcome, project_status')
  if (summaryRes.error) {
    return NextResponse.json({ error: summaryRes.error.message }, { status: 500 })
  }
  const summaryRows = (summaryRes.data || []) as Record<string, unknown>[]

  return NextResponse.json({
    date,
    targets,
    follow_ups: followUps,
    summary: {
      status: countBy(summaryRows, 'status'),
      outcome: countBy(summaryRows, 'outcome'),
      project_status: countBy(summaryRows, 'project_status'),
    },
  }, { headers: { 'Cache-Control': 'private, no-store' } })
}
