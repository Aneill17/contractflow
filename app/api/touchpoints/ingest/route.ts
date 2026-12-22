import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { ingestTouchpoint } from '@/lib/projectDb'
import { projectErrorResponse } from '@/lib/projectApi'

export const dynamic = 'force-dynamic'

/**
 * POST /api/touchpoints/ingest
 * Future email / phone / LinkedIn / meeting sync lands here.
 * Auth: staff session or x-api-key (ASSISTANT_API_KEY), same as /api/ingest.
 * Repeat source + external_id returns the existing row.
 * Optional signal / signals, next_step, and next_step_date write ranking
 * signals and next steps. Live Gmail or phone sync is not wired yet.
 */
export async function POST(req: NextRequest) {
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }

  try {
    const supabase = createServerClient()
    const result = await ingestTouchpoint(supabase, body as Record<string, unknown>)
    return NextResponse.json(result, { status: result.deduped ? 200 : 201 })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
