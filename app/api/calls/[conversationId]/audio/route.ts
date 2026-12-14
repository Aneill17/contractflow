import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { isUuid } from '@/lib/sales'
import {
  MAX_AUDIO_BYTES,
  extensionFor,
  markProcessingError,
  processCall,
  uploadRecording,
} from '@/lib/callProcessing'

export const dynamic = 'force-dynamic'
export const revalidate = 0
export const maxDuration = 300

/**
 * POST /api/calls/[conversationId]/audio
 * Multipart field `file`, or JSON { storage_path } after a signed upload.
 * Saves the recording and runs transcription plus analysis.
 */
export async function POST(req: NextRequest, { params }: { params: { conversationId: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isUuid(params.conversationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })

  const supabase = createServerClient()
  const { data: conversation, error } = await supabase
    .from('conversations')
    .select('id, contact_id, recording_path')
    .eq('id', params.conversationId)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!conversation) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const contentType = req.headers.get('content-type') || ''
  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData()
      const file = form.get('file')
      if (!(file instanceof File)) return NextResponse.json({ error: 'file is required' }, { status: 400 })
      if (file.size > MAX_AUDIO_BYTES) return NextResponse.json({ error: 'File is over 25MB' }, { status: 400 })
      const path = conversation.recording_path
        || `${conversation.contact_id}/${conversation.id}.${extensionFor(file.type, file.name)}`
      await uploadRecording(supabase, path, await file.arrayBuffer(), file.type || 'application/octet-stream')
      await supabase.from('conversations').update({ recording_path: path, processing_status: 'pending' }).eq('id', conversation.id)
    } else {
      const body = await req.json().catch(() => null)
      const storagePath = typeof body?.storage_path === 'string' ? body.storage_path.trim() : ''
      if (!storagePath) return NextResponse.json({ error: 'storage_path or a file is required' }, { status: 400 })
      if (!storagePath.startsWith(`${conversation.contact_id}/`)) {
        return NextResponse.json({ error: 'storage_path is not for this contact' }, { status: 400 })
      }
      const patch: Record<string, unknown> = { recording_path: storagePath, processing_status: 'pending' }
      if (Number.isFinite(Number(body.duration_sec)) && Number(body.duration_sec) >= 0) {
        patch.duration_sec = Math.round(Number(body.duration_sec))
      }
      await supabase.from('conversations').update(patch).eq('id', conversation.id)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upload failed'
    return NextResponse.json({ error: message }, { status: 500 })
  }

  try {
    await processCall(supabase, conversation.id)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Processing failed'
    await markProcessingError(supabase, conversation.id, message)
    return NextResponse.json({ error: message, conversation_id: conversation.id }, { status: 502 })
  }

  return NextResponse.json({ ok: true, conversation_id: conversation.id, processing_status: 'done' })
}
