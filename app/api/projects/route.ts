import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { createProject, listProjects, pipelineBucketCounts, updateProject } from '@/lib/projectDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { cleanText } from '@/lib/sales'
import { inList, PROJECT_STAGES, HOUSING_NEEDS } from '@/lib/projects'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const supabase = createServerClient()
    const projects = await listProjects(supabase)
    const params = req.nextUrl.searchParams
    const province = cleanText(params.get('province'))
    const sector = cleanText(params.get('sector'))
    const stage = cleanText(params.get('stage'))
    const housing = cleanText(params.get('housing_need'))
    const tier = cleanText(params.get('tier'))
    const q = (cleanText(params.get('q')) || '').toLowerCase()
    const sort = cleanText(params.get('sort')) || 'tier'
    const zone = cleanText(params.get('strike_zone'))

    let filtered = projects.filter((row) => {
      if (province && row.province !== province) return false
      if (sector && row.sector !== sector) return false
      if (stage && inList(PROJECT_STAGES, stage) && row.stage !== stage) return false
      if (housing && inList(HOUSING_NEEDS, housing) && row.housing_need !== housing) return false
      if (tier && String(row.tier) !== tier) return false
      if (zone && row.strike_zone !== zone) return false
      if (q) {
        const hay = [row.name, row.city_region, row.sector, row.owner_proponent, row.primary_gcs, row.external_id]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    filtered = [...filtered].sort((a, b) => {
      if (sort === 'score') return (b.total_score || 0) - (a.total_score || 0) || a.tier - b.tier
      if (sort === 'name') return a.name.localeCompare(b.name)
      return a.tier - b.tier || (b.total_score || 0) - (a.total_score || 0)
    })

    let buckets: Record<string, number> = {
      new_leads: 0,
      internal_referrals: 0,
      quarterly_check_ins: 0,
      nurture_drip: 0,
    }
    try {
      buckets = await pipelineBucketCounts(supabase)
    } catch {
      // Hub still loads if contact links are empty.
    }

    return NextResponse.json({
      projects: filtered,
      total: filtered.length,
      buckets,
      sectors: Array.from(new Set(projects.map((row) => row.sector).filter(Boolean))),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return projectErrorResponse(err)
  }
}

export async function POST(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }

  try {
    const supabase = createServerClient()
    const project = await createProject(supabase, body as Record<string, unknown>)
    return NextResponse.json(project, { status: 201 })
  } catch (err) {
    return projectErrorResponse(err)
  }
}

export async function PATCH(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }
  const id = cleanText((body as Record<string, unknown>).id)
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })

  try {
    const supabase = createServerClient()
    const project = await updateProject(supabase, id, body as Record<string, unknown>)
    return NextResponse.json(project)
  } catch (err) {
    return projectErrorResponse(err)
  }
}
