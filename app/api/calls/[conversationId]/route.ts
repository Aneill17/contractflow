import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { CALL_OUTCOMES, cleanText, isIsoDate, isUuid } from '@/lib/sales'
import { signedPlaybackUrl } from '@/lib/callProcessing'
import type { CallAnalysis } from '@/lib/callTypes'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const SELECT = `
  *,
  contacts (id, name, company, role, email, phone, linkedin_url, linkedin_status, project_name, project_location, province, project_status, project_est_start, suggested_opener, outcome, next_step, next_step_date)
`

export async function GET(req: NextRequest, { params }: { params: { conversationId: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isUuid(params.conversationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })

  const supabase = createServerClient()
  const { data, error } = await supabase.from('conversations').select(SELECT).eq('id', params.conversationId).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const playback_url = data.recording_path ? await signedPlaybackUrl(supabase, data.recording_path) : null
  return NextResponse.json({ ...data, playback_url }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PATCH(req: NextRequest, { params }: { params: { conversationId: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isUuid(params.conversationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })

  const supabase = createServerClient()
  const { data: current, error: loadError } = await supabase
    .from('conversations')
    .select('id, contact_id, analysis, summary')
    .eq('id', params.conversationId)
    .maybeSingle()
  if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 })
  if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const patch: Record<string, unknown> = {}
  if ('summary' in body) patch.summary = typeof body.summary === 'string' ? body.summary : ''
  if ('outcome' in body) {
    const outcome = cleanText(body.outcome)
    if (outcome && !(CALL_OUTCOMES as readonly string[]).includes(outcome)) {
      return NextResponse.json({ error: 'Invalid outcome' }, { status: 400 })
    }
    patch.outcome = outcome
  }
  if ('duration_sec' in body) {
    const duration = Number(body.duration_sec)
    if (!Number.isFinite(duration) || duration < 0) return NextResponse.json({ error: 'Invalid duration' }, { status: 400 })
    patch.duration_sec = Math.round(duration)
  }

  const analysis = { ...(current.analysis || {}) } as CallAnalysis
  if (body.analysis && typeof body.analysis === 'object') {
    Object.assign(analysis, body.analysis)
    if (analysis.next_step_date && !isIsoDate(analysis.next_step_date)) {
      return NextResponse.json({ error: 'next_step_date must be YYYY-MM-DD' }, { status: 400 })
    }
    patch.analysis = analysis
  }

  if (body.mark_email_sent === true) {
    const email = analysis.follow_up_email
    if (!email?.body) return NextResponse.json({ error: 'There is no follow-up email to mark sent' }, { status: 400 })
    analysis.follow_up_email = { ...email, sent: true }
    patch.analysis = analysis
    await supabase.from('conversations').insert({
      contact_id: current.contact_id,
      type: 'email',
      direction: 'outbound',
      summary: email.body,
      next_action: email.subject || null,
      actor: user.name || 'Austin',
    })
  }

  if (body.apply_suggested_outcome === true && analysis.outcome_guess) {
    patch.outcome = analysis.outcome_guess
    await supabase.from('contacts').update({
      outcome: analysis.outcome_guess,
      next_step: analysis.next_step || null,
      next_step_date: analysis.next_step_date,
    }).eq('id', current.contact_id)
  }

  if (!Object.keys(patch).length) return NextResponse.json({ error: 'No fields to update' }, { status: 400 })

  const { data, error } = await supabase.from('conversations').update(patch).eq('id', params.conversationId).select(SELECT).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const playback_url = data.recording_path ? await signedPlaybackUrl(supabase, data.recording_path) : null
  return NextResponse.json({ ...data, playback_url })
}
