import { createBrowserClient } from '@supabase/ssr'

// Client-safe helpers. Staff session checks live in lib/auth-server.ts
// so this module can be imported from Client Components without the service-role key.

export async function getAuthHeaders(): Promise<Record<string, string>> {
  if (typeof window === 'undefined') return {}
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !anonKey) return {}
    const sb = createBrowserClient(url, anonKey)
    const { data: { session } } = await sb.auth.getSession()
    return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
  } catch {
    return {}
  }
}

// Strip financial fields from contract for staff role
export function stripFinancials(contract: Record<string, unknown>) {
  const stripped = { ...contract }
  const financialFields = [
    'price_per_unit',
    'damage_deposit',
    'payment_due',
    'payment_method',
    'quote_line_items',
    'quote_schedule',
    'generated_contract',
  ]
  for (const field of financialFields) {
    stripped[field] = null
  }
  return stripped
}
