import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { projectContactPatchFromBody } from '@/lib/projectDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { ProjectSchemaError } from '@/lib/projectDb'
import { missingRelation } from '@/lib/projects'
import { isUuid } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isUuid(params.id)) return NextResponse.json({ error: 'id must be a uuid' }, { status: 400 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'JSON body is required' }, { status: 400 })
  }

  const { patch, error } = projectContactPatchFromBody(body as Record<string, unknown>)
  if (error) return NextResponse.json({ error }, { status: 400 })

  try {
    const supabase = createServerClient()
    const { data, error: updateError } = await supabase
      .from('project_contacts')
      .update(patch)
      .eq('id', params.id)
      .select('*')
      .maybeSingle()
    if (updateError && missingRelation(updateError.message)) throw new ProjectSchemaError()
    if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Project contact not found' }, { status: 404 })
    return NextResponse.json(data)
  } catch (err) {
    return projectErrorResponse(err)
  }
}
