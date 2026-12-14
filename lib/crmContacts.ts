import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  cleanText,
  contactWriteFromBody,
  isUuid,
  normalizeEmail,
  normalizeLinkedIn,
} from '@/lib/sales'

export interface ContactIdentity {
  id: string
  name: string
  company: string | null
  email: string | null
  linkedin_url?: string | null
  created_at: string
}

function normName(value: string | null | undefined): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeEmail(a)
  const right = normalizeEmail(b)
  return !!left && left === right
}

export function sameLinkedIn(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeLinkedIn(a)
  const right = normalizeLinkedIn(b)
  return !!left && left === right
}

export function sameNameCompany(
  a: { name?: string | null; company?: string | null },
  b: { name?: string | null; company?: string | null },
): boolean {
  const name = normName(a.name)
  if (!name || name !== normName(b.name)) return false
  return normName(a.company) === normName(b.company)
}

export async function loadContactIdentities(supabase: SupabaseClient): Promise<ContactIdentity[]> {
  const { data, error } = await supabase
    .from('contacts')
    .select('id, name, company, email, linkedin_url, created_at')
    .order('created_at', { ascending: true })
  if (error) {
    if (/linkedin_url/i.test(error.message)) {
      const fallback = await supabase
        .from('contacts')
        .select('id, name, company, email, created_at')
        .order('created_at', { ascending: true })
      if (fallback.error) throw new Error(fallback.error.message)
      return (fallback.data || []).map((row) => ({ ...row, linkedin_url: null }))
    }
    throw new Error(error.message)
  }
  return (data || []) as ContactIdentity[]
}

export function matchContact(
  contacts: ContactIdentity[],
  input: { email?: unknown; linkedin_url?: unknown; name?: unknown; company?: unknown },
  mode: 'email-or-name' | 'email-or-linkedin',
): ContactIdentity | null {
  const email = normalizeEmail(input.email)
  if (email) {
    const byEmail = contacts.find((row) => sameEmail(row.email, email))
    if (byEmail) return byEmail
  }
  if (mode === 'email-or-linkedin') {
    const linkedin = normalizeLinkedIn(input.linkedin_url)
    if (linkedin) {
      const byLinkedIn = contacts.find((row) => sameLinkedIn(row.linkedin_url, linkedin))
      if (byLinkedIn) return byLinkedIn
    }
    return null
  }
  const name = cleanText(input.name)
  if (!name) return null
  return contacts.find((row) => sameNameCompany(row, { name, company: cleanText(input.company) })) || null
}

export async function findContactById(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase.from('contacts').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

export async function findOrCreateContact(
  supabase: SupabaseClient,
  input: Record<string, unknown>,
): Promise<{ contact: Record<string, unknown>; created: boolean }> {
  const contactId = cleanText(input.contact_id)
  if (contactId) {
    if (!isUuid(contactId)) {
      throw Object.assign(new Error('contact_id must be a uuid'), { status: 400 })
    }
    const existing = await findContactById(supabase, contactId)
    if (!existing) throw Object.assign(new Error('Contact not found'), { status: 404 })
    return { contact: existing as Record<string, unknown>, created: false }
  }

  const email = normalizeEmail(input.email)
  const linkedin = cleanText(input.linkedin_url)
  if (!email && !linkedin) {
    throw Object.assign(new Error('contact_id, email, or linkedin_url is required'), { status: 400 })
  }

  const identities = await loadContactIdentities(supabase)
  const matched = matchContact(identities, input, 'email-or-linkedin')
  if (matched) {
    const existing = await findContactById(supabase, matched.id)
    if (!existing) throw Object.assign(new Error('Contact not found'), { status: 404 })
    return { contact: existing as Record<string, unknown>, created: false }
  }

  const name = cleanText(input.name) || (email ? email.split('@')[0] : 'Unknown contact')
  // `source` on ingest is the conversation channel used for dedupe, not the contact source enum.
  const writeInput: Record<string, unknown> = { ...input, name }
  delete writeInput.contact_id
  delete writeInput.source
  delete writeInput.type
  delete writeInput.direction
  delete writeInput.summary
  delete writeInput.external_id
  delete writeInput.actor
  delete writeInput.contract_id
  const contactSource = cleanText(input.contact_source)
  if (contactSource) writeInput.source = contactSource
  const { patch, error } = contactWriteFromBody(writeInput, { requireName: true })
  if (error) throw Object.assign(new Error(error), { status: 400 })

  // Ingest `source` is the conversation channel, not the contact source enum.
  if (patch.source && !['direct', 'referral', 'event', 'cold'].includes(String(patch.source))) {
    delete patch.source
  }
  if (!patch.source) patch.source = 'direct'
  if (!patch.status) patch.status = 'prospect'

  const { data, error: insertError } = await supabase.from('contacts').insert(patch).select('*').single()
  if (insertError) throw Object.assign(new Error(insertError.message), { status: 500 })
  return { contact: data as Record<string, unknown>, created: true }
}
