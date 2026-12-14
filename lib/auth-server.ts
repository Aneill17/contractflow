import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { createServerClient as createSsrClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { secretsMatch } from '@/lib/secretCompare'
import { isStaffProfile, staffRole, type StaffProfile } from '@/lib/staffAccess'

export type UserRole = 'owner' | 'staff'

export interface AuthUser {
  id: string
  email: string
  role: UserRole
  name: string
}

const ASSISTANT_USER: AuthUser = {
  id: 'assistant',
  email: 'assistant@contractflow.local',
  role: 'owner',
  name: 'Assistant',
}

type ProfileResult = { data: StaffProfile | null; error: { message: string } | null }

const PROFILE_COLUMNS = 'role, role_type, name, email'

async function readProfile(
  load: (columns: string) => PromiseLike<ProfileResult>,
): Promise<StaffProfile | null> {
  const first = await load(PROFILE_COLUMNS)
  if (!first.error) return first.data
  if (!/role_type/i.test(first.error.message)) return null
  const second = await load('role, name, email')
  if (second.error) return null
  return second.data
}

function toAuthUser(user: { id: string; email?: string | null }, profile: StaffProfile): AuthUser | null {
  if (!isStaffProfile(profile)) return null
  return {
    id: user.id,
    email: profile.email || user.email || '',
    role: staffRole(profile),
    name: profile.name || user.email || 'Team',
  }
}

async function userFromBearer(token: string): Promise<AuthUser | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null

  const supabase = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data.user) return null
  const user = data.user

  const profile = await readProfile((columns) =>
    supabase.from('user_profiles').select(columns).eq('id', user.id).maybeSingle() as PromiseLike<ProfileResult>,
  )
  if (!profile) return null
  return toAuthUser(user, profile)
}

async function userFromCookies(): Promise<AuthUser | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null

  const cookieStore = cookies()
  const supabase = createSsrClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[]) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options as Parameters<typeof cookieStore.set>[2])
          })
        } catch {
          // Route handlers can set cookies; ignore if the store is read-only.
        }
      },
    },
  })

  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return null
  const user = data.user

  const profile = await readProfile((columns) =>
    supabase.from('user_profiles').select(columns).eq('id', user.id).maybeSingle() as PromiseLike<ProfileResult>,
  )
  if (!profile) return null
  return toAuthUser(user, profile)
}

/**
 * Staff session (cookie or Authorization bearer) or the assistant API key.
 * Client-portal accounts (role_type = client) are rejected.
 */
export async function getAuthUser(req: NextRequest): Promise<AuthUser | null> {
  const providedKey = req.headers.get('x-api-key')
  if (await secretsMatch(providedKey, process.env.ASSISTANT_API_KEY)) {
    return ASSISTANT_USER
  }

  const header = req.headers.get('authorization')
  const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (token) {
    const fromBearer = await userFromBearer(token)
    if (fromBearer) return fromBearer
  }

  return userFromCookies()
}
