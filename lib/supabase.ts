import { createBrowserClient } from '@supabase/ssr'

type BrowserClient = ReturnType<typeof createBrowserClient>

let browserClient: BrowserClient | null = null

function browserClientInstance(): BrowserClient {
  if (browserClient) return browserClient
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY')
  }
  browserClient = createBrowserClient(url, anonKey)
  return browserClient
}

/**
 * Browser Supabase client. Session cookies come from @supabase/ssr so
 * middleware can see the login. The service-role key is not in this module.
 */
export const supabase = new Proxy({} as BrowserClient, {
  get(_target, prop, receiver) {
    const client = browserClientInstance()
    const value = Reflect.get(client, prop, receiver)
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(client) : value
  },
}) as BrowserClient
