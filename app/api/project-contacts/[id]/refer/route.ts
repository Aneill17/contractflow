import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { loadContactIdentities } from '@/lib/crmContacts'
import { linkProjectContact } from '@/lib/projectDb'
import { projectErrorResponse } from '@/lib/projectApi'
import { ProjectSchemaError } from '@/lib/projectDb'
import { missingRelation } from '@/lib/projects'
import { cleanText, isUuid } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

/**
 * POST /api/project-contacts/[id]/refer
 * Marks the current person as referred / wrong contact and creates the
 * referred person's card on the same project + company.
 */
export async function POST(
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
  const input = body as Record<string, unknown>
  const name = cleanText(input.name)
  if (!name) return NextResponse.json({ error: 'Referred person name is required' }, { status: 400 })

  try {
    const supabase = createServerClient()
    const currentRes = await supabase.from('project_contacts').select('*').eq('id', params.id).maybeSingle()
    if (currentRes.error && missingRelation(currentRes.error.message)) throw new ProjectSchemaError()
    if (currentRes.error) return NextResponse.json({ error: currentRes.error.message }, { status: 500 })
    if (!currentRes.data) return NextResponse.json({ error: 'Project contact not found' }, { status: 404 })

    const current = currentRes.data
    const companyRes = await supabase.from('project_companies').select('*').eq('id', current.project_company_id).maybeSingle()
    const company = companyRes.data

    await supabase
      .from('project_contacts')
      .update({ follow_up_status: 'referred', pipeline_bucket: 'nurture_drip' })
      .eq('id', current.id)

    await supabase
      .from('contacts')
      .update({ outcome: 'wrong_contact' })
      .eq('id', current.contact_id)

    const identities = await loadContactIdentities(supabase)
    const referred = await linkProjectContact(supabase, identities, {
      project_id: current.project_id,
      project_company_id: current.project_company_id,
      company: company?.name,
      side: company?.side,
      name,
      role: input.role,
      phone: input.phone,
      email: input.email,
      linkedin_url: input.linkedin_url,
      referred_by_contact_id: current.contact_id,
      referral_discount_note: input.referral_discount_note,
      pipeline_bucket: 'internal_referrals',
      follow_up_status: 'never_spoken_to',
      relevance: input.relevance || 'highly_relevant',
      warm_path_note: cleanText(input.warm_path_note) || `Internal referral from previous contact.`,
    })

    const referrer = await supabase.from('contacts').select('name').eq('id', current.contact_id).maybeSingle()
    if (referred.project_contact.contact_id) {
      await supabase
        .from('contacts')
        .update({
          source: 'referral',
          referred_by: referrer.data?.name || 'Internal referral',
        })
        .eq('id', referred.project_contact.contact_id)
    }

    return NextResponse.json({
      previous: { ...current, follow_up_status: 'referred' },
      referred,
    }, { status: 201 })
  } catch (err) {
    return projectErrorResponse(err)
  }
}
