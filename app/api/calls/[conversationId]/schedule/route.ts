import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { cleanText, isUuid } from '@/lib/sales'
import { calendarTemplateLink, ensureHeather } from '@/lib/callProcessing'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function POST(req: NextRequest, { params }: { params: { conversationId: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isUuid(params.conversationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })

  const body = await req.json().catch(() => ({}))
  const supabase = createServerClient()
  const { data: conversation, error } = await supabase
    .from('conversations')
    .select('id, summary, follow_up_date, analysis, contacts(name, company, email, phone, project_name, project_location)')
    .eq('id', params.conversationId)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!conversation) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const contact = Array.isArray(conversation.contacts) ? conversation.contacts[0] : conversation.contacts
  const analysis = conversation.analysis && typeof conversation.analysis === 'object' ? conversation.analysis as Record<string, unknown> : {}
  const purpose = cleanText(body.purpose) || cleanText(analysis.next_step) || conversation.summary || 'Discovery meeting'
  const times = cleanText(body.suggested_times) || ''
  const agenda = cleanText(body.agenda) || (Array.isArray(analysis.discovery_questions) ? analysis.discovery_questions.join('\n') : '')
  const when = cleanText(body.date) || conversation.follow_up_date || (typeof analysis.next_step_date === 'string' ? analysis.next_step_date : null)

  const name = contact?.name || 'Contact'
  const company = contact?.company || ''
  const project = contact?.project_name || ''
  const title = `Schedule: ${name}${project ? ` — ${project}` : company ? ` — ${company}` : ''}`
  const description = [
    `Purpose: ${purpose}`,
    project ? `Project: ${project}${contact?.project_location ? ` (${contact.project_location})` : ''}` : '',
    company ? `Company: ${company}` : '',
    contact?.phone ? `Phone: ${contact.phone}` : '',
    contact?.email ? `Email: ${contact.email}` : '',
    times ? `Suggested times: ${times}` : '',
    agenda ? `Agenda:\n${agenda}` : '',
    'Book this for Austin Neill. Heather is the EA.',
  ].filter(Boolean).join('\n')

  let heatherId: string
  try {
    heatherId = await ensureHeather(supabase)
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not assign Heather' }, { status: 500 })
  }

  const { data: task, error: taskError } = await supabase
    .from('tasks')
    .insert({
      title,
      description,
      assigned_to: heatherId,
      priority: 'high',
      status: 'open',
      due_date: when,
      notes: `From call ${conversation.id}`,
    })
    .select('id, title, description, status, due_date, assigned_to')
    .single()

  if (taskError || !task) return NextResponse.json({ error: taskError?.message || 'Could not create the task' }, { status: 500 })

  return NextResponse.json({
    task,
    calendar_url: calendarTemplateLink(title, description, when),
  }, { status: 201 })
}
