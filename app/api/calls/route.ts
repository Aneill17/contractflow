import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { CALL_OUTCOMES, cleanText, isUuid } from '@/lib/sales'
import { createRecordingUpload, extensionFor } from '@/lib/callProcessing'

export const dynamic = 'force-dynamic'
export const revalidate = 0

/** Create the call row and a signed upload URL for the private recordings bucket. */
export async function POST(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  const contactId = cleanText(body.contact_id)
  if (!contactId || !isUuid(contactId)) return NextResponse.json({ error: 'contact_id must be a uuid' }, { status: 400 })

  const outcome = cleanText(body.outcome)
  if (outcome && !(CALL_OUTCOMES as readonly string[]).includes(outcome)) {
    return NextResponse.json({ error: 'Invalid outcome' }, { status: 400 })
  }
  const duration = Number(body.duration_sec)
  const mime = cleanText(body.content_type) || 'audio/webm'
  const filename = cleanText(body.filename) || 'call.webm'

  const supabase = createServerClient()
  const { data: contact, error: contactError } = await supabase.from('contacts').select('id').eq('id', contactId).maybeSingle()
  if (contactError) return NextResponse.json({ error: contactError.message }, { status: 500 })
  if (!contact) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })

  const { data: conversation, error } = await supabase
    .from('conversations')
    .insert({
      contact_id: contactId,
      type: 'call',
      direction: 'outbound',
      summary: typeof body.summary === 'string' ? body.summary.trim() : '',
      actor: user.name || 'Austin',
      outcome,
      duration_sec: Number.isFinite(duration) && duration >= 0 ? Math.round(duration) : null,
      script_checks: Array.isArray(body.script_checks) ? body.script_checks.map(String) : [],
      processing_status: 'pending',
    })
    .select('id, contact_id')
    .single()

  if (error || !conversation) return NextResponse.json({ error: error?.message || 'Could not create the call' }, { status: 500 })

  const path = `${contactId}/${conversation.id}.${extensionFor(mime, filename)}`
  try {
    const upload = await createRecordingUpload(supabase, path)
    await supabase.from('conversations').update({ recording_path: upload.path }).eq('id', conversation.id)
    return NextResponse.json({ conversation_id: conversation.id, upload }, { status: 201 })
  } catch (err) {
    return NextResponse.json({
      conversation_id: conversation.id,
      error: err instanceof Error ? err.message : 'Upload URL failed',
    }, { status: 500 })
  }
}
