import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { bulkUpsertProjects, seedVerifiedProjects } from '@/lib/projectDb'
import { projectErrorResponse } from '@/lib/projectApi'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const MAX_ROWS = 500

/**
 * POST /api/projects/bulk
 * Body: { "projects": [ ... ] } to upsert, or { "seed": true } to load the
 * 80 verified BC/AB projects and 55 priority contacts. Existing contacts /
 * call targets are matched, never deleted.
 */
export async function POST(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }
  const input = body as { seed?: unknown; projects?: unknown }

  try {
    const supabase = createServerClient()
    if (input.seed === true) {
      const seeded = await seedVerifiedProjects(supabase)
      return NextResponse.json(seeded)
    }

    const projects = input.projects
    if (!Array.isArray(projects) || projects.length === 0) {
      return NextResponse.json({ error: 'projects must be a non-empty array, or send { "seed": true }' }, { status: 400 })
    }
    if (projects.length > MAX_ROWS) {
      return NextResponse.json({ error: `projects is limited to ${MAX_ROWS} rows` }, { status: 400 })
    }

    const bulk = await bulkUpsertProjects(supabase, projects)
    return NextResponse.json({
      created: bulk.results.filter((row) => row.action === 'created').length,
      updated: bulk.results.filter((row) => row.action === 'updated').length,
      results: bulk.results,
      errors: bulk.errors,
    })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
