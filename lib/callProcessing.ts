import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CALL_OUTCOMES, type CallOutcome, addDays, cleanText, isIsoDate } from '@/lib/sales'
import { checklistItems, DEFAULT_SALES_SCRIPT, type SalesScriptContent } from '@/lib/salesScript'
import { RECORDING_BUCKET, type CallAnalysis } from '@/lib/callTypes'
import { afterLoggedCall } from '@/lib/rankingDb'

export { RECORDING_BUCKET }
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024
export const PROCESSING_STATUSES = ['pending', 'transcribing', 'analyzing', 'done', 'error'] as const
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number]
export type { CallAnalysis }

export function extensionFor(mime: string, filename: string): string {
  const fromName = filename.split('.').pop()?.toLowerCase()
  if (fromName && ['webm', 'm4a', 'mp4', 'mp3', 'wav', 'ogg', 'caf', 'mpeg'].includes(fromName)) return fromName
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a'
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
  if (mime.includes('wav')) return 'wav'
  if (mime.includes('ogg')) return 'ogg'
  return 'webm'
}

export async function createRecordingUpload(
  supabase: SupabaseClient,
  path: string,
): Promise<{ path: string; token: string; signedUrl: string }> {
  const { data, error } = await supabase.storage.from(RECORDING_BUCKET).createSignedUploadUrl(path, { upsert: true })
  if (error || !data) {
    throw new Error(error?.message || 'Could not prepare the recording upload. Run migration 024 so the call-recordings bucket exists.')
  }
  return data
}

export async function uploadRecording(
  supabase: SupabaseClient,
  path: string,
  body: Blob | ArrayBuffer,
  contentType: string,
): Promise<void> {
  const { error } = await supabase.storage.from(RECORDING_BUCKET).upload(path, body, {
    contentType,
    upsert: true,
  })
  if (error) throw new Error(error.message)
}

export async function signedPlaybackUrl(supabase: SupabaseClient, path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(RECORDING_BUCKET).createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

async function transcribe(buffer: Buffer, filename: string, mime: string): Promise<string> {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY is not set')
  const form = new FormData()
  const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
  form.append('file', new File([bytes], filename, { type: mime || 'application/octet-stream' }))
  form.append('model', 'whisper-1')
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error?.message || `Transcription failed (${res.status})`)
  return String(body.text || '').trim()
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : []
}

function parseAnalysis(raw: unknown, script: SalesScriptContent): CallAnalysis {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const guess = cleanText(value.outcome_guess)
  const learned = value.learned && typeof value.learned === 'object' ? value.learned as Record<string, unknown> : {}
  const email = value.follow_up_email && typeof value.follow_up_email === 'object'
    ? value.follow_up_email as Record<string, unknown>
    : {}
  const nextDate = cleanText(value.next_step_date)
  const objections = Array.isArray(value.objections)
    ? value.objections.map((item) => {
        const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}
        return {
          label: String(row.label || ''),
          handled: String(row.handled || ''),
          suggestion: String(row.suggestion || ''),
        }
      }).filter((item) => item.label)
    : []
  return {
    summary: String(value.summary || ''),
    outcome_guess: guess && (CALL_OUTCOMES as readonly string[]).includes(guess) ? guess as CallOutcome : null,
    points_covered: asStringArray(value.points_covered),
    points_missed: asStringArray(value.points_missed),
    objections,
    learned: {
      crew_size: String(learned.crew_size || ''),
      dates: String(learned.dates || ''),
      decision_makers: String(learned.decision_makers || ''),
    },
    coaching_note: String(value.coaching_note || ''),
    follow_up_email: {
      subject: String(email.subject || ''),
      body: String(email.body || ''),
      sent: email.sent === true,
    },
    discovery_questions: asStringArray(value.discovery_questions).slice(0, 6),
    next_step: String(value.next_step || ''),
    next_step_date: nextDate && isIsoDate(nextDate) ? nextDate : null,
  }
}

async function analyze(transcript: string, notes: string, script: SalesScriptContent, manualChecks: string[]): Promise<CallAnalysis> {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY is not set')
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini'
  const points = checklistItems(script).map((item) => `${item.id}: ${item.label}`).join('\n')
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: `You review sales calls for Elias Range Stays, workforce housing in BC and Alberta. Austin Neill is the caller. Return JSON only.
Messaging: one point of contact for crew housing so the PM and crew stay focused on the build. Do not lead with cost savings; cost is often a pass-through.
Proof point: Maxwell Floors' crew on the Cowichan District Hospital project.
The follow-up email is from Austin Neill, Elias Range Stays, and uses that messaging.
outcome_guess must be one of: ${CALL_OUTCOMES.join(', ')} or null.
next_step_date is YYYY-MM-DD or null. discovery_questions has 3 to 6 items.
points_covered and points_missed use these ids:
${points}`,
        },
        {
          role: 'user',
          content: `Checklist Austin ticked himself: ${manualChecks.join(', ') || 'none'}.
Austin's notes: ${notes || 'none'}

Transcript:
${transcript || '(no transcript)'}`,
        },
      ],
    }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error?.message || `Analysis failed (${res.status})`)
  const text = body.choices?.[0]?.message?.content || '{}'
  return parseAnalysis(JSON.parse(text), script)
}

async function loadScript(supabase: SupabaseClient): Promise<SalesScriptContent> {
  const { data } = await supabase.from('sales_scripts').select('content').eq('is_active', true).limit(1).maybeSingle()
  if (data?.content && typeof data.content === 'object') return data.content as SalesScriptContent
  return DEFAULT_SALES_SCRIPT
}

export async function processCall(supabase: SupabaseClient, conversationId: string): Promise<void> {
  const { data: conversation, error } = await supabase
    .from('conversations')
    .select('id, contact_id, summary, recording_path, script_checks, outcome')
    .eq('id', conversationId)
    .single()
  if (error || !conversation) throw new Error(error?.message || 'Conversation not found')
  if (!conversation.recording_path) throw new Error('No recording is attached')

  await supabase.from('conversations').update({ processing_status: 'transcribing', processing_error: null }).eq('id', conversationId)

  const downloaded = await supabase.storage.from(RECORDING_BUCKET).download(conversation.recording_path)
  if (downloaded.error || !downloaded.data) {
    throw new Error(downloaded.error?.message || 'Could not read the recording')
  }
  const buffer = Buffer.from(await downloaded.data.arrayBuffer())
  if (buffer.byteLength > MAX_AUDIO_BYTES) throw new Error('Recording is over 25MB')
  const filename = conversation.recording_path.split('/').pop() || 'call.webm'
  const transcript = await transcribe(buffer, filename, downloaded.data.type || 'audio/webm')

  await supabase.from('conversations').update({
    processing_status: 'analyzing',
    transcript,
  }).eq('id', conversationId)

  const script = await loadScript(supabase)
  const checks = Array.isArray(conversation.script_checks) ? conversation.script_checks.map(String) : []
  const analysis = await analyze(transcript, conversation.summary || '', script, checks)

  const conversationPatch: Record<string, unknown> = {
    processing_status: 'done',
    processing_error: null,
    transcript,
    analysis,
  }
  if (!conversation.outcome && analysis.outcome_guess) conversationPatch.outcome = analysis.outcome_guess
  if (analysis.summary && !conversation.summary) conversationPatch.summary = analysis.summary
  if (analysis.next_step) conversationPatch.next_action = analysis.next_step
  if (analysis.next_step_date) conversationPatch.follow_up_date = analysis.next_step_date

  await supabase.from('conversations').update(conversationPatch).eq('id', conversationId)

  const { data: contact } = await supabase
    .from('contacts')
    .select('outcome, next_step, next_step_date')
    .eq('id', conversation.contact_id)
    .maybeSingle()
  if (!contact) return
  const contactPatch: Record<string, unknown> = {}
  if (!contact.outcome && analysis.outcome_guess) contactPatch.outcome = analysis.outcome_guess
  if (!contact.next_step && analysis.next_step) contactPatch.next_step = analysis.next_step
  if (!contact.next_step_date && analysis.next_step_date) contactPatch.next_step_date = analysis.next_step_date
  if (Object.keys(contactPatch).length) {
    await supabase.from('contacts').update(contactPatch).eq('id', conversation.contact_id)
  }

  try {
    await afterLoggedCall(supabase, {
      id: conversationId,
      contact_id: conversation.contact_id,
      type: 'call',
      outcome: conversation.outcome || analysis.outcome_guess,
      summary: analysis.summary || conversation.summary,
      transcript,
    })
  } catch {
    // Ranking tables may not exist yet. The call record itself is already saved.
  }
}

export async function markProcessingError(supabase: SupabaseClient, conversationId: string, message: string) {
  await supabase.from('conversations').update({
    processing_status: 'error',
    processing_error: message.slice(0, 500),
  }).eq('id', conversationId)
}

export async function ensureHeather(supabase: SupabaseClient): Promise<string> {
  const { data: existing } = await supabase.from('staff').select('id, name').ilike('name', 'Heather (EA)').limit(1).maybeSingle()
  if (existing?.id) return existing.id
  const { data, error } = await supabase
    .from('staff')
    .insert({ name: 'Heather (EA)', role: 'admin', status: 'active', notes: 'Austin\'s EA. Books discovery calls.' })
    .select('id')
    .single()
  if (error || !data) throw new Error(error?.message || 'Could not create Heather\'s staff row')
  return data.id
}

export function calendarTemplateLink(title: string, details: string, date: string | null): string {
  const params = new URLSearchParams({ action: 'TEMPLATE', text: title, details })
  if (date && isIsoDate(date)) {
    const start = date.replace(/-/g, '')
    const end = addDays(date, 1).replace(/-/g, '')
    params.set('dates', `${start}/${end}`)
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}
