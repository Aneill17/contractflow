import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { loadContactIdentities, matchContact, type ContactIdentity } from '@/lib/crmContacts'
import { cleanText, contactWriteFromBody } from '@/lib/sales'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const MAX_ROWS = 500

/**
 * POST /api/targets/bulk
 * Upsert contacts / call targets. Match an existing row on email, otherwise
 * on name + company (case-insensitive). Omitted fields are left unchanged.
 */
export async function POST(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const targets = body && typeof body === 'object' && !Array.isArray(body)
    ? (body as { targets?: unknown }).targets
    : null
  if (!Array.isArray(targets) || targets.length === 0) {
    return NextResponse.json({ error: 'targets must be a non-empty array' }, { status: 400 })
  }
  if (targets.length > MAX_ROWS) {
    return NextResponse.json({ error: `targets is limited to ${MAX_ROWS} rows` }, { status: 400 })
  }

  const supabase = createServerClient()
  let identities: ContactIdentity[]
  try {
    identities = await loadContactIdentities(supabase)
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to load contacts' }, { status: 500 })
  }

  const results: { index: number; id: string; action: 'created' | 'updated'; name: string; matched_on: 'email' | 'name_company' | null }[] = []
  const errors: { index: number; error: string }[] = []

  for (let index = 0; index < targets.length; index++) {
    const raw = targets[index]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push({ index, error: 'Each target must be an object' })
      continue
    }
    const item = raw as Record<string, unknown>
    const email = cleanText(item.email)
    const name = cleanText(item.name)
    if (!email && !name) {
      errors.push({ index, error: 'Each target needs an email or a name' })
      continue
    }

    const matched = matchContact(identities, item, 'email-or-name')
    const { patch, error } = contactWriteFromBody(item, { requireName: !matched })
    if (error) {
      errors.push({ index, error })
      continue
    }

    if (matched) {
      if (Object.keys(patch).length === 0) {
        results.push({
          index,
          id: matched.id,
          action: 'updated',
          name: matched.name,
          matched_on: email ? 'email' : 'name_company',
        })
        continue
      }
      const { data, error: updateError } = await supabase
        .from('contacts')
        .update(patch)
        .eq('id', matched.id)
        .select('id, name, company, email, created_at')
        .single()
      if (updateError) {
        errors.push({ index, error: updateError.message })
        continue
      }
      const updated = data as ContactIdentity
      const at = identities.findIndex((row) => row.id === matched.id)
      if (at >= 0) identities[at] = { ...identities[at], ...updated }
      results.push({
        index,
        id: matched.id,
        action: 'updated',
        name: updated.name || matched.name,
        matched_on: email && matched.email && matched.email.toLowerCase() === email.toLowerCase() ? 'email' : 'name_company',
      })
      continue
    }

    if (!patch.name) {
      errors.push({ index, error: 'Name is required to create a contact' })
      continue
    }
    if (!patch.source) patch.source = 'direct'
    if (!patch.status) patch.status = 'prospect'

    const { data, error: insertError } = await supabase
      .from('contacts')
      .insert(patch)
      .select('id, name, company, email, created_at')
      .single()
    if (insertError) {
      errors.push({ index, error: insertError.message })
      continue
    }
    const created = data as ContactIdentity
    identities.push(created)
    results.push({
      index,
      id: created.id,
      action: 'created',
      name: created.name,
      matched_on: null,
    })
  }

  return NextResponse.json({
    created: results.filter((row) => row.action === 'created').length,
    updated: results.filter((row) => row.action === 'updated').length,
    results,
    errors,
  })
}
